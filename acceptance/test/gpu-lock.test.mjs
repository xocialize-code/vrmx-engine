// M4 W3: the machine's GPU lock (acceptance/gpu-lock.mjs), on a lock directory of the test's own. Since AB-T-0698 it
// implements the fleet GPU lock (AB-D-0307): version-1 claims, since in Unix seconds, waiting/ and announce/ beside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { acquireGpuLock, lockStatus, heldByEnv, gpuTenants } from '../gpu-lock.mjs';

const child = path.join(import.meta.dirname, 'lock-child.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vrmxg-lock-test-'));
const run = (...args) => new Promise((resolve) => { const p = spawn(process.execPath, [child, ...args], { stdio: 'inherit', env: { ...process.env, VRMXG_GPU_LOCK_HELD: '', FLEET_GPU_HELD: '' } }); p.on('exit', resolve); });
/** A pid that is certainly gone: a process that has exited. */
const deadPid = () => spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout.trim();
/** A version-1 claim as another writer (bridge gpu, Gaea) would write it. */
const claimFile = (file, c) => fs.writeFileSync(file, JSON.stringify({ v: 1, kind: 'exclusive', since: Date.now() / 1000, ...c }));

test('take, status, release; a second take waits for the first', async () => {
  const dir = path.join(tmp(), 'lock');
  const release = await acquireGpuLock({ dir, who: 'test' });
  const owner = JSON.parse(fs.readFileSync(path.join(dir, 'owner.json'), 'utf8'));
  assert.deepEqual(Object.keys(owner).sort(), ['host', 'kind', 'pid', 'since', 'v', 'who']);
  assert.equal(owner.v, 1); assert.equal(owner.kind, 'exclusive'); assert.equal(owner.who, 'test');
  assert.ok(Math.abs(owner.since - Date.now() / 1000) < 5, `since is Unix seconds (${owner.since})`);
  assert.equal(lockStatus(dir).pid, process.pid);
  assert.equal(release.held, process.pid);
  assert.deepEqual(release.tenants, []);
  assert.equal(process.env.VRMXG_GPU_LOCK_HELD, String(process.pid));
  assert.equal(process.env.FLEET_GPU_HELD, String(process.pid));
  for (const d of ['announce', 'waiting']) assert.ok(fs.statSync(path.join(path.dirname(dir), d)).isDirectory(), `${d}/ made beside the lock`);
  assert.ok(heldByEnv(dir));
  release();
  assert.equal(lockStatus(dir), null);
  assert.equal(process.env.VRMXG_GPU_LOCK_HELD, undefined, 'released: the env no longer names a holder');
  assert.equal(process.env.FLEET_GPU_HELD, undefined);
  // a live holder (this test's parent process) is waited for, and the wait times out naming it
  fs.mkdirSync(dir); claimFile(path.join(dir, 'owner.json'), { pid: process.ppid, who: 'live' });
  const queued = path.join(path.dirname(dir), 'waiting', `${process.pid}.json`);
  let sawQueued = null;
  await assert.rejects(acquireGpuLock({ dir, waitMs: 500, pollMs: 5, onWait: () => setTimeout(() => { sawQueued = fs.existsSync(queued) && JSON.parse(fs.readFileSync(queued, 'utf8')); }, 10) }), (e) => e.code === 'GPU_LOCK_TIMEOUT' && new RegExp(`held by pid ${process.ppid} \\(live\\) since \\d{4}-`).test(e.message));
  assert.equal(sawQueued?.kind, 'waiting', 'a queued taker writes waiting/<pid>.json');
  assert.ok(!fs.existsSync(queued), 'and removes it when it stops waiting');
  assert.equal(lockStatus(dir).pid, process.ppid, 'a live holder is never taken over');
  fs.rmSync(dir, { recursive: true });
});

test('a stale lock (dead owner) is taken over by exactly one of several waiters at a time', async () => {
  const base = tmp(), dir = path.join(base, 'lock'), log = path.join(base, 'log');
  fs.mkdirSync(dir); claimFile(path.join(dir, 'owner.json'), { pid: +deadPid(), who: 'dead' });
  await Promise.all(Array.from({ length: 6 }, () => run(dir, log, 'hold')));
  const lines = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => l.split(' '));
  assert.equal(lines.length, 12);
  assert.ok(lines.every((l) => l[0] === 'start' || l[3] === 'mine'), 'no holder lost the lock to another');
  // starts and ends alternate: never two holders at once
  lines.forEach((l, i) => assert.equal(l[0], i % 2 ? 'end' : 'start', `line ${i}: ${l.join(' ')}`));
  for (let i = 0; i < lines.length; i += 2) assert.equal(lines[i][1], lines[i + 1][1]);
  assert.equal(lockStatus(dir), null);
  assert.deepEqual(fs.readdirSync(base).filter((f) => !['log', 'announce', 'waiting'].includes(f)), [], 'no takeover guard or set-aside directory left');
  assert.deepEqual(fs.readdirSync(path.join(base, 'waiting')), [], 'no queued claim left');
});

test('a status read racing the holder\'s release never throws', async () => {
  const dir = path.join(tmp(), 'lock');
  let reads = 0, done = false;
  const churn = run(dir, '/dev/null', 'churn', '400').then(() => { done = true; });
  while (!done) { lockStatus(dir); reads++; if (reads % 50 === 0) await new Promise((r) => setImmediate(r)); }
  await churn;
  assert.ok(reads > 100);
});

test('inside a holder\'s child the take is a no-op that names the outer holder', async () => {
  const dir = path.join(tmp(), 'lock');
  const release = await acquireGpuLock({ dir, who: 'outer' });
  const inner = await acquireGpuLock({ dir, who: 'inner', waitMs: 0 });
  assert.equal(inner.held, process.pid);
  inner();
  assert.equal(lockStatus(dir).pid, process.pid, 'the inner no-op release leaves the outer lock');
  release();
});

test('a live pid that started after the claim was written (a reused pid) is a dead holder, taken over', async () => {
  const dir = path.join(tmp(), 'lock');
  // the parent process is alive, but it started long after a claim written 30 days ago: not the claim's writer
  fs.mkdirSync(dir); claimFile(path.join(dir, 'owner.json'), { pid: process.ppid, who: 'before reboot', since: Date.now() / 1000 - 30 * 86400 });
  assert.equal(lockStatus(dir).alive, false);
  const release = await acquireGpuLock({ dir, waitMs: 2000, pollMs: 5 });
  assert.equal(lockStatus(dir).pid, process.pid);
  release();
});

test('an owner.json that is not a version-1 claim counts as no owner: stale after a minute, not before', async () => {
  const dir = path.join(tmp(), 'lock');
  fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({ pid: process.ppid, who: 'old format', since: Date.now() }));
  assert.equal(lockStatus(dir).noOwner, true);
  await assert.rejects(acquireGpuLock({ dir, waitMs: 30, pollMs: 5 }));
  const old = new Date(Date.now() - 120000); fs.utimesSync(dir, old, old);
  const release = await acquireGpuLock({ dir, waitMs: 2000, pollMs: 5 });
  release();
});

test('FLEET_GPU_HELD from bridge gpu run makes the take a no-op', async () => {
  const dir = path.join(tmp(), 'lock');
  fs.mkdirSync(dir); claimFile(path.join(dir, 'owner.json'), { pid: process.ppid, who: 'bridge gpu run' });
  const saved = process.env.FLEET_GPU_HELD, savedOurs = process.env.VRMXG_GPU_LOCK_HELD;
  process.env.FLEET_GPU_HELD = String(process.ppid);
  process.env.VRMXG_GPU_LOCK_HELD = deadPid(); // a stale value left by an old holder doesn't hide FLEET_GPU_HELD
  try {
    assert.ok(heldByEnv(dir));
    const inner = await acquireGpuLock({ dir, waitMs: 0 });
    assert.equal(inner.held, process.ppid);
    inner();
    assert.equal(lockStatus(dir).pid, process.ppid);
  } finally {
    if (saved === undefined) delete process.env.FLEET_GPU_HELD; else process.env.FLEET_GPU_HELD = saved;
    if (savedOurs === undefined) delete process.env.VRMXG_GPU_LOCK_HELD; else process.env.VRMXG_GPU_LOCK_HELD = savedOurs;
  }
});

test('announced GPU work: live claims only, one tenant per drawing process, temporary names skipped', () => {
  const base = tmp(), dir = path.join(base, 'lock'), ann = path.join(base, 'announce');
  assert.deepEqual(gpuTenants(dir), [], 'no folder: nobody announces');
  fs.mkdirSync(ann);
  const now = Date.now() / 1000, write = (name, c) => fs.writeFileSync(path.join(ann, name), JSON.stringify({ v: 1, kind: 'announce', since: now, ...c }));
  write(`${process.ppid}.gaea.json`, { pid: process.ppid, gpu_pid: process.pid, who: 'gaea', detail: { plugin: 'x' } });
  write(`${process.pid}.mlx-engine.json`, { pid: process.pid, who: 'mlx-engine', detail: { model: 'y' } });
  write(`${deadPid()}.gone.json`, { pid: +deadPid(), who: 'gone' });
  write(`${process.pid}.gaea.json.sb-38118dc1-0250NV`, { pid: process.pid, who: 'temporary' });
  write('.hidden.json', { pid: process.pid, who: 'hidden' });
  fs.writeFileSync(path.join(ann, 'broken.json'), '{');
  const t = gpuTenants(dir);
  assert.equal(t.length, 1, JSON.stringify(t));
  assert.equal(t[0].pid, process.pid);
  assert.deepEqual(t[0].who.split(' + ').sort(), ['gaea', 'mlx-engine']);
  assert.deepEqual(t[0].detail, { plugin: 'x', model: 'y' });
});

test('an owner.json that is not an exclusive claim, or names a bad gpu_pid, is not a live holder', () => {
  const dir = path.join(tmp(), 'lock');
  fs.mkdirSync(dir); claimFile(path.join(dir, 'owner.json'), { kind: 'announce', pid: process.ppid, who: 'wrong kind' });
  assert.equal(lockStatus(dir).noOwner, true);
  claimFile(path.join(dir, 'owner.json'), { pid: process.ppid, gpu_pid: 0, who: 'bad gpu_pid' });
  assert.equal(lockStatus(dir).alive, false);
});

test('an old copy\'s lock (/tmp/vrmxg-gpu.lock) with a live holder is waited for; a dead one is ignored', () => {
  const base = tmp(), legacy = path.join(base, 'legacy.lock');
  fs.mkdirSync(legacy); fs.writeFileSync(path.join(legacy, 'owner.json'), JSON.stringify({ pid: process.ppid, who: 'old script', since: Date.now() }));
  const take = (extra) => spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { acquireGpuLock } from ${JSON.stringify(path.join(import.meta.dirname, '..', 'gpu-lock.mjs'))};
     try { const r = await acquireGpuLock({ dir: ${JSON.stringify(path.join(base, 'lock'))}, waitMs: 100, pollMs: 5 }); r(); console.log('took'); }
     catch (e) { console.log(e.code, e.message); }`], { encoding: 'utf8', env: { ...process.env, VRMXG_GPU_LOCK_HELD: '', FLEET_GPU_HELD: '', VRMXG_GPU_LEGACY_LOCK: legacy, ...extra } }).stdout;
  assert.match(take(), /GPU_LOCK_TIMEOUT .*legacy\.lock \(an old copy of gpu-lock\.mjs\) is held by pid \d+ \(old script\)/);
  fs.writeFileSync(path.join(legacy, 'owner.json'), JSON.stringify({ pid: +deadPid(), who: 'old script', since: Date.now() }));
  assert.equal(take().trim(), 'took');
});

test('an empty FLEET_GPU_DIR counts as unset, as bridge gpu reads it', () => {
  const out = spawnSync(process.execPath, ['--input-type=module', '-e', `import { FLEET_DIR, LOCK_DIR } from ${JSON.stringify(path.join(import.meta.dirname, '..', 'gpu-lock.mjs'))}; console.log(FLEET_DIR, LOCK_DIR)`],
    { encoding: 'utf8', env: { ...process.env, FLEET_GPU_DIR: '', VRMXG_GPU_LOCK: '' } }).stdout.trim();
  assert.equal(out, '/Users/Shared/fleet-gpu /Users/Shared/fleet-gpu/exclusive.lock');
});
