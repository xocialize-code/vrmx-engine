// cloth-wkwebview.sh's rows → results/cloth-wkwebview.json: per run (origin, load) the final world, the per-step run (as its
// digest) and the restore in mid-walk, each compared with Node's (results/cloth.json), and the scenario's own checks. Exit 1
// on an error, a time-out, a failed check or a difference.
//   node acceptance/cloth/cloth-wkwebview-summary.mjs <wkwebview-shots.json> <results dir>
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { clothPerformed } from '../../apps/playground/src/cloth-check.js';

const [file, out] = process.argv.slice(2);
const rows = JSON.parse(fs.readFileSync(file, 'utf8')), node = JSON.parse(fs.readFileSync(path.join(out, 'cloth.json'), 'utf8')).node;
const runs = rows.map((r) => {
  const { run = null, ...x } = r.result ?? {};
  const runDigest = createHash('sha256').update(JSON.stringify(run)).digest('hex');
  const differs = [x.final !== node.final && 'the final world', runDigest !== node.runDigest && 'the per-step run', x.restored?.final !== node.restored.final && 'the restore'].filter(Boolean);
  const performed = !!x.restored && clothPerformed(x), errors = r.errors ?? [], ok = !differs.length && performed && !errors.length && !r.timedOut;
  console.log(String(r.origin).padEnd(8), String(r.case).padEnd(32), 'final', x.final, differs.length ? `DIFFERS FROM NODE (${differs.join(', ')})` : 'same as Node', performed ? 'checks pass' : 'CHECKS FAIL', `${x.stepMs} ms a step`, errors.slice(0, 2).join(' '), r.timedOut ? 'TIMED OUT' : '');
  return { origin: r.origin, case: r.case, ua: r.ua, ...x, runDigest, sameAsNode: !differs.length, errors, timedOut: !!r.timedOut, ok };
});
const pass = runs.length === 4 && runs.every((r) => r.ok);
fs.writeFileSync(path.join(out, 'cloth-wkwebview.json'), JSON.stringify({ check: 'live cloth replays exactly, WKWebView over the custom scheme and loopback against Node', pass, node, runs }, null, 1) + '\n');
console.log(pass ? 'PASS' : 'FAIL');
process.exit(pass ? 0 : 1);
