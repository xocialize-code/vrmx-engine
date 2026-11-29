// M4 W3 (AB-T-0575): one GPU runner at a time on this machine. Exact-frame checks only hold on a quiet GPU (AB-D-0278:
// macOS 27.3 beta's Metal draws a rare odd MSAA frame while another process loads the GPU, AB-T-0589), so every runner
// that draws for a result takes this lock first, from any repository or session.
// Since AB-T-0698 this is a Node implementation of the fleet GPU lock (AB-D-0307), the same lock `bridge gpu run` takes:
// the folder /Users/Shared/fleet-gpu (FLEET_GPU_DIR overrides it), the lock its directory exclusive.lock made with mkdir
// (atomic) holding owner.json, a version-1 claim ({ v: 1, kind: "exclusive", pid, who, since in Unix seconds, host }).
// A lock whose holder is gone is stale and is taken over; so is one whose pid now belongs to a process that started
// after the claim (the folder survives reboots, so pids are reused); one with no readable owner.json is stale after a
// minute (a runner that died between mkdir and writing it).
//   node acceptance/gpu-lock.mjs run [--who name] [--wait seconds] -- <command> [args…]   hold it while a command runs
//   node acceptance/gpu-lock.mjs status                                                   who holds it, if anyone
//   node acceptance/gpu-lock.mjs held                                                     exit 0 if the env names the live holder
//   import { acquireGpuLock } from './gpu-lock.mjs'; const release = await acquireGpuLock({ who }); … release();
// VRMXG_GPU_LOCK overrides the lock directory itself (tests). A child of a holder sees FLEET_GPU_HELD and
// VRMXG_GPU_LOCK_HELD (the holder's pid) and doesn't take it again, so a locked runner can call other locked runners,
// and a runner started under `bridge gpu run` runs inside its hold.
// Taking over a stale lock is serialised by a second directory (<lock>.takeover), and whoever takes the lock reads
// owner.json back: two waiters that both saw the same dead owner can't both end up holding it. A queued taker writes
// waiting/<pid>.json. Processes that announce GPU work (announce/, Gaea, MLX hosts) are never waited for: the holder
// is told who was drawing when it took the lock (release.tenants, FLEET_GPU_QUIET_AT_START for `run`'s command).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

// an empty value counts as unset, as bridge gpu reads it
export const FLEET_DIR = process.env.FLEET_GPU_DIR || '/Users/Shared/fleet-gpu';
export const LOCK_DIR = process.env.VRMXG_GPU_LOCK || path.join(FLEET_DIR, 'exclusive.lock');
/** The lock before AB-T-0698. An old copy of this script (an old worktree) still takes it, so for now a taker also
 * waits while it has a live holder: the old and the new lock would not exclude each other otherwise. */
export const LEGACY_LOCK_DIR = process.env.VRMXG_GPU_LEGACY_LOCK || '/tmp/vrmxg-gpu.lock'; // the override is for tests
const OWNER = 'owner.json';
const REUSE_TOLERANCE = 2; // seconds a process may have started after a claim's `since` and still own it (AB-D-0307)

const nowSeconds = () => Date.now() / 1000;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const starts = new Map(); // pid → { start, at }: a status read in a loop asks ps once a second at most
/** When a process started, in Unix seconds (ps gives whole seconds), or null when it can't be read. */
function processStart(pid) {
  if (pid === process.pid) return Math.floor(nowSeconds() - process.uptime());
  const c = starts.get(pid);
  if (c && Date.now() - c.at < 1000) return c.start;
  const r = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } });
  const t = Date.parse(r.stdout?.trim() ?? '');
  const start = Number.isFinite(t) ? t / 1000 : null;
  starts.set(pid, { start, at: Date.now() });
  return start;
}
/** The claim's process is alive and is the one that wrote it (not a later process given the same pid). */
function owns(pid, since) {
  if (!alive(pid)) return false;
  const started = processStart(pid);
  return started == null || typeof since !== 'number' || started <= since + REUSE_TOLERANCE;
}
const positive = (n) => Number.isInteger(n) && n > 0;
const live = (c) => owns(c.pid, c.since) && (c.gpu_pid == null || (positive(c.gpu_pid) && owns(c.gpu_pid, c.since)));

/** A version-1 claim, or null for anything else (unknown keys are kept and ignored). */
function readClaim(file) {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    return c?.v === 1 && typeof c.kind === 'string' && positive(c.pid) && typeof c.who === 'string' && typeof c.since === 'number' ? c : null;
  } catch { return null; }
}
const readOwner = (dir) => { const c = readClaim(path.join(dir, OWNER)); return c?.kind === 'exclusive' ? c : null; };
const claim = (kind, who) => JSON.stringify({ v: 1, kind, pid: process.pid, who, since: nowSeconds(), host: os.hostname() }) + '\n';
/** Writes a whole file under a temporary name, then renames it into place (readers see all of it or nothing). */
function writeAtomic(file, text) {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

/**
 * Who holds the lock: { v, kind, pid, who, since (Unix seconds), host, alive }, or null when it is free. Safe against
 * the holder releasing meanwhile (the directory going between any two reads gives null, never a throw).
 */
export function lockStatus(dir = LOCK_DIR) {
  const o = readOwner(dir);
  if (o) return { ...o, alive: live(o) };
  let since;
  try { since = fs.statSync(dir).mtimeMs / 1000; } catch { return null; } // released (or never taken)
  const again = readOwner(dir); // owner.json may have been written between the two reads
  if (again) return { ...again, alive: live(again) };
  return { pid: null, who: null, since, alive: false, noOwner: true };
}

/**
 * The processes announcing GPU work in the fleet folder (announce/), one per drawing process (gpu_pid, else pid):
 * [{ pid, who, since, detail }]. Empty when the folder doesn't exist. Read-only: stale files are bridge gpu's to sweep.
 */
export function gpuTenants(dir = LOCK_DIR) {
  const folder = path.join(path.dirname(dir), 'announce');
  let names;
  try { names = fs.readdirSync(folder); } catch { return []; }
  const byPid = new Map();
  for (const name of names) {
    if (!name.endsWith('.json') || name.startsWith('.')) continue; // atomic writers' temporary names
    const c = readClaim(path.join(folder, name));
    if (!c || c.kind !== 'announce' || !live(c)) continue;
    const pid = c.gpu_pid ?? c.pid, t = byPid.get(pid);
    if (!t) byPid.set(pid, { pid, who: c.who, since: c.since, detail: { ...(c.detail ?? {}) } });
    else {
      if (!t.who.split(' + ').includes(c.who)) t.who += ` + ${c.who}`;
      t.since = Math.min(t.since, c.since);
      Object.assign(t.detail, c.detail ?? {});
    }
  }
  return [...byPid.values()].sort((a, b) => a.since - b.since);
}

/** The old lock's live holder ({ pid, who, legacy: true }), or null. Its owner.json had no v and since in ms. */
function legacyHolder(dir) {
  if (path.resolve(dir) === path.resolve(LEGACY_LOCK_DIR)) return null;
  try {
    const o = JSON.parse(fs.readFileSync(path.join(LEGACY_LOCK_DIR, OWNER), 'utf8'));
    return positive(o?.pid) && alive(o.pid) && o.pid !== process.pid ? { pid: o.pid, who: o.who ?? null, legacy: true } : null;
  } catch { return null; }
}

/** The folder, announce/ and waiting/, made when missing (an exclusive taker may; announcers never do, AB-D-0307). */
function ensureFolder(dir) {
  if (process.env.VRMXG_GPU_LOCK && path.resolve(dir) === path.resolve(process.env.VRMXG_GPU_LOCK)) return; // a test's own lock: nothing beside it
  const root = path.dirname(dir);
  for (const d of [root, path.join(root, 'announce'), path.join(root, 'waiting')]) {
    try { fs.mkdirSync(d, { mode: 0o755 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

/**
 * Removes the lock if it is still the stale one seen (`seen`: the status that looked stale), under <dir>.takeover so
 * that only one waiter at a time clears it. Returns whether it removed it.
 */
function clearStale(dir, seen) {
  const stale = (s) => !!s && (s.noOwner ? nowSeconds() - s.since > 60 : !s.alive);
  if (!stale(seen)) return false;
  const guard = `${dir}.takeover`;
  try { fs.mkdirSync(guard); } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    // a takeover guard left by a waiter that died mid-takeover (the window is a few ms): stale after 10 s
    try { if (Date.now() - fs.statSync(guard).mtimeMs > 10000) fs.rmSync(guard, { recursive: true, force: true }); } catch { /* gone */ }
    return false;
  }
  try {
    const now = lockStatus(dir); // re-read under the guard: another waiter may already have taken it over
    if (!now || !stale(now) || now.pid !== seen.pid) return false;
    // rename first (atomic), then delete the renamed copy: nothing deletes a directory it didn't just move aside
    const aside = `${dir}.stale-${process.pid}-${Date.now()}`;
    try { fs.renameSync(dir, aside); } catch { return false; }
    fs.rmSync(aside, { recursive: true, force: true });
    return true;
  } finally { fs.rmSync(guard, { recursive: true, force: true }); }
}

/** The pids the environment names as the holder: FLEET_GPU_HELD (bridge gpu run, and us) and VRMXG_GPU_LOCK_HELD (us). */
const heldPids = () => ['FLEET_GPU_HELD', 'VRMXG_GPU_LOCK_HELD'].map((k) => +(process.env[k] || 0)).filter(positive);
/** The live owner's pid when the environment names it (either variable: a stale one doesn't hide the other), else 0. */
function nestedIn(s) { return s?.alive && heldPids().includes(s.pid) ? s.pid : 0; }

/**
 * Takes the lock, waiting up to `waitMs` for the holder. Resolves to release(); rejects on time-out naming the holder.
 * release.held is the holder's pid (this process's, or the outer holder's when this was a no-op inside a holder's child).
 * release.tenants is who announced GPU work when the lock was taken (empty: the GPU was quiet as far as anyone says).
 * Inside a holder's child (FLEET_GPU_HELD or VRMXG_GPU_LOCK_HELD names the live holder) it resolves at once to a no-op.
 * @param {{ who?: string, waitMs?: number, dir?: string, onWait?: (holder: any) => void, pollMs?: number }} [o]
 * @returns {Promise<(() => void) & { held: number, tenants: object[] }>}
 */
export async function acquireGpuLock({ who = path.basename(process.argv[1] ?? 'node'), waitMs = 4 * 3600 * 1000, dir = LOCK_DIR, onWait = null, pollMs = 1000 } = {}) {
  const held = nestedIn(lockStatus(dir));
  if (held) return Object.assign(() => {}, { held, tenants: gpuTenants(dir) });
  ensureFolder(dir);
  const queued = path.join(path.dirname(dir), 'waiting', `${process.pid}.json`);
  let waiting = false, told = false;
  const unqueue = () => { if (waiting) { waiting = false; try { fs.rmSync(queued, { force: true }); } catch { /* gone */ } } };
  const start = Date.now();
  try {
    for (;;) {
      const legacy = legacyHolder(dir);
      let made = false;
      if (!legacy) try { fs.mkdirSync(dir, { mode: 0o755 }); made = true; } catch (e) { if (e.code !== 'EEXIST') throw e; }
      if (made) {
        fs.writeFileSync(path.join(dir, OWNER), claim('exclusive', who));
        // read it back: only the owner it names holds the lock
        if (readOwner(dir)?.pid === process.pid) {
          let released = false;
          const release = Object.assign(() => {
            if (released) return; released = true;
            if (readOwner(dir)?.pid === process.pid) {
              const aside = `${dir}.released-${process.pid}-${Date.now()}`;
              try { fs.renameSync(dir, aside); fs.rmSync(aside, { recursive: true, force: true }); } catch { /* already gone */ }
            }
            for (const k of ['VRMXG_GPU_LOCK_HELD', 'FLEET_GPU_HELD']) if (process.env[k] === String(process.pid)) delete process.env[k];
            process.off('exit', release);
          }, { held: process.pid, tenants: gpuTenants(dir) });
          process.on('exit', release);
          process.env.VRMXG_GPU_LOCK_HELD = process.env.FLEET_GPU_HELD = String(process.pid);
          return release;
        }
        continue; // someone else's owner.json: back off
      }
      const s = legacy ?? lockStatus(dir);
      if (!legacy && s && clearStale(dir, s)) continue;
      if (Date.now() - start > waitMs) {
        const h = legacyHolder(dir) ?? lockStatus(dir);
        const where = h?.legacy ? `${LEGACY_LOCK_DIR} (an old copy of gpu-lock.mjs)` : dir;
        throw Object.assign(new Error(`gpu-lock: ${where} is held by pid ${h?.pid} (${h?.who})${h?.since ? ` since ${new Date(h.since * 1000).toISOString()}` : ''}`), { code: 'GPU_LOCK_TIMEOUT' });
      }
      if (!told && s) {
        told = true;
        onWait?.(s);
        try { writeAtomic(queued, claim('waiting', who)); waiting = true; } catch { /* best-effort: status only */ }
      }
      await sleep(pollMs);
    }
  } finally { unqueue(); }
}

/** Whether the env names the lock's live owner (the shell runners' check before re-running under it). */
export function heldByEnv(dir = LOCK_DIR) {
  return !!nestedIn(lockStatus(dir));
}

/** For runners: say who a waiting runner waits for. */
export const sayWaiting = (who) => (h) => console.error(`gpu-lock: ${who} waiting for pid ${h?.pid} (${h?.who})`);

if (process.argv[1] === import.meta.filename) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'status') {
    const s = lockStatus(), tenants = gpuTenants();
    console.log(s ? JSON.stringify(s) : 'free');
    if (tenants.length) console.log(`announced GPU work: ${tenants.map((t) => `${t.who} (pid ${t.pid})`).join(', ')}`);
  } else if (cmd === 'held') {
    process.exit(heldByEnv() ? 0 : 1);
  } else if (cmd === 'run') {
    const sep = rest.indexOf('--');
    const opts = sep < 0 ? [] : rest.slice(0, sep), argv = sep < 0 ? rest : rest.slice(sep + 1);
    const opt = (k) => { const i = opts.indexOf(k); return i < 0 ? null : opts[i + 1]; };
    if (!argv.length) { console.error('usage: gpu-lock.mjs run [--who name] [--wait seconds] -- <command> [args…]'); process.exit(2); }
    const who = opt('--who') ?? path.basename(argv[0]);
    let release;
    try { release = await acquireGpuLock({ who, waitMs: opt('--wait') ? +opt('--wait') * 1000 : undefined, onWait: sayWaiting(who) }); }
    catch (e) { if (e.code !== 'GPU_LOCK_TIMEOUT') throw e; console.error(e.message); process.exit(75); } // the wait ran out: bridge gpu run's code for it
    if (release.tenants.length) console.error(`gpu-lock: ${who} holds the lock, but GPU work is announced: ${release.tenants.map((t) => `${t.who} (pid ${t.pid})`).join(', ')}`);
    // the holder's pid, passed through: inside an outer holder that is the outer holder's, not this process's
    // nested inside another holder (bridge gpu run), its own sample of the start stands
    const quiet = release.held !== process.pid && process.env.FLEET_GPU_QUIET_AT_START ? process.env.FLEET_GPU_QUIET_AT_START : release.tenants.length ? 'no' : 'yes';
    const env = { ...process.env, VRMXG_GPU_LOCK_HELD: String(release.held), FLEET_GPU_HELD: String(release.held), FLEET_GPU_QUIET_AT_START: quiet };
    const child = spawn(argv[0], argv.slice(1), { stdio: 'inherit', env });
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => child.kill(sig));
    child.on('exit', (code, sig) => { release(); process.exit(code ?? (sig ? 128 + (os.constants.signals[sig] ?? 0) : 0)); }); // as bridge gpu run
  } else {
    console.error('usage: gpu-lock.mjs status | held | run [--who name] [--wait seconds] -- <command> [args…]');
    process.exit(2);
  }
}
