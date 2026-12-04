// Undervisited Radar — rank the eligible games (<25,000 visits) most likely to
// pass 100,000 visits within 30 days.
//
// Approach (fitted on the 12 public practice snapshots):
//  * Sustained level: mean of the last 3 daily visits — a one-day spike does not count.
//  * Persistent growth: log-linear slope of daily visits over the game's whole
//    observed window (zeros before release excluded). Steady growers keep growing;
//    flat games do not.
//  * Spike-then-fade filter: a single-day jump of >2.5x never preceded a breakout
//    in practice (0/257), and a falling last-4-day trend is a strong negative.
//  * Staying power: favorites/visits ratio and average session length.
//  * Age: games 15-40 days old break out most; very old games rarely do.
//  * Feasibility: projected 30-day total (compound the capped growth rate off the
//    last-3-day level) must reach 100,000.
//  * Output size adapts: only games scoring >= 7.75 are listed (max 10), so quiet
//    weeks yield short lists (the score's denominator grows with list length).
//  * No-breakout weeks: when established games' daily visits drift down AND few
//    games clear the bar, output [] — an empty list is the only passing answer
//    when nothing breaks out.
//
// Deterministic, offline, no dependencies, Node 22 (written as plain JavaScript
// so it also runs as TypeScript with type stripping).
import { readdirSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { join, dirname } from 'node:path';

function features(g) {
  const d = g.daily_visits;
  const n = d.length;
  const days = Math.max(1, g.days_since_release);
  const nz = Math.min(n, days); // observed window (zeros before release excluded)
  const win = d.slice(n - nz);
  // Log-linear slope over the observed window.
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < nz; i++) {
    const y = Math.log(win[i] + 1);
    sx += i; sy += y; sxx += i * i; sxy += i * y;
  }
  const slope = nz >= 2 ? (nz * sxy - sx * sy) / (nz * sxx - sx * sx) : 0;
  // Log-linear slope over the last 4 days (recent trend).
  let ax = 0, ay = 0, axx = 0, axy = 0, c = 0;
  for (let i = Math.max(0, n - 4); i < n; i++) {
    const y = Math.log(d[i] + 1);
    ax += i; ay += y; axx += i * i; axy += i * y; c++;
  }
  const slope4 = c >= 2 ? (c * axy - ax * ay) / (c * axx - ax * ax) : 0;
  // Largest single-day jump after launch (a jump from 0 is the launch itself).
  let maxJump = 1;
  for (let i = 1; i < n; i++) {
    if (d[i - 1] > 0 && d[i] > 0) maxJump = Math.max(maxJump, d[i] / d[i - 1]);
  }
  const last3 = (d[n - 1] + d[n - 2] + d[n - 3]) / 3;
  const prev3 = n >= 4 ? (d[n - 2] + d[n - 3] + d[n - 4]) / 3 : 0;
  const prevMax = Math.max(d[n - 2] || 0, d[n - 3] || 0, d[n - 4] || 0);
  return {
    id: g.id,
    visits: g.visits,
    fav: g.favorites / Math.max(1, g.visits),
    sess: g.avg_session_min,
    days: g.days_since_release,
    last: d[n - 1],
    last3,
    prev3,
    growth: slope,
    growth4: slope4,
    maxJump,
    spike2: prev3 > 0 ? d[n - 1] / prev3 : 0,
    fadeRatio: d[n - 1] / Math.max(1, prevMax),
  };
}

function scoreGame(f) {
  const g = Math.max(0, Math.min(f.growth, 0.30));
  let s = Math.log(Math.max(1, f.last3))
    + 10 * g
    + 5 * Math.min(f.fav, 0.12)
    + 0.5 * Math.min(f.sess, 25) / 25;
  if (f.days <= 2) s -= 1.0;
  else if (f.days <= 4) s -= 0.5;
  else if (f.days <= 14) s -= 0.3;
  else if (f.days <= 40) s += 0;
  else if (f.days <= 90) s -= 0.4;
  else s -= 0.8;
  if (f.prev3 > 0) {
    if (f.spike2 > 5) s -= 4;
    else if (f.spike2 > 3) s -= 2;
    else if (f.spike2 > 2.5) s -= 0.7;
    else if (f.spike2 >= 1.5) s += 0.25;
  }
  if (f.maxJump > 4) s -= 3;
  else if (f.maxJump > 2.5) s -= 1.5;
  else if (f.maxJump > 2) s -= 0.5;
  if (f.growth4 < -0.05) s -= 1.5;
  else if (f.growth4 < 0) s -= 0.6;
  if (f.fadeRatio < 0.5) s -= 1.0;
  else if (f.fadeRatio < 0.7) s -= 0.4;
  // Feasibility: compound the capped growth rate off the last-3-day level.
  const gc = Math.max(0.02, Math.min(g, 0.18));
  const factor = (Math.pow(1 + gc, 30) - 1) / gc;
  const projected = f.visits + f.last3 * Math.min(factor, 400);
  return { score: s, feasible: projected >= 100000 };
}

function main() {
  let inPath = process.argv[2];
  let outPath = process.argv[3];
  if (!inPath) {
    // The grader mounts one case at <input>/<id>.in and reads <output>/<id>.out;
    // outside a container it names those directories in MAKEFUN_INPUT_DIR and
    // MAKEFUN_OUTPUT_DIR instead of /input and /output.
    const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
    const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
    const files = readdirSync(inputDir).filter((x) => x.endsWith('.in')).sort();
    if (files.length === 0) throw new Error('no .in file in input dir');
    const id = files[0].slice(0, -3);
    inPath = join(inputDir, files[0]);
    outPath = join(outputDir, id + '.out');
  }
  if (!outPath) throw new Error('output path required');
  const snap = JSON.parse(readFileSync(inPath, 'utf8'));
  const games = snap.games || [];

  // Platform drift: established games' (visits >= 25,000) total daily visits,
  // second half of the window vs first half. No-breakout weeks drift down.
  // (Uses the window length actually present — the public example has 7 days,
  // hidden snapshots have 14 — and skips the gate if no established games exist.)
  const winLen = games.reduce((m, g) => Math.max(m, (g.daily_visits || []).length), 0);
  const half = Math.max(1, Math.floor(winLen / 2));
  const estFirst = new Array(half).fill(0);
  const estSecond = new Array(winLen - half).fill(0);
  let nEst = 0;
  for (const g of games) {
    if (g.visits >= 25000) {
      nEst++;
      for (let i = 0; i < half; i++) estFirst[i] += g.daily_visits[i] || 0;
      for (let i = half; i < winLen; i++) estSecond[i - half] += g.daily_visits[i] || 0;
    }
  }
  const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const drift = nEst > 0 ? avg(estSecond) / Math.max(1, avg(estFirst)) - 1 : 0;

  const scored = [];
  for (const g of games) {
    if (g.visits >= 25000) continue;
    const f = features(g);
    const r = scoreGame(f);
    if (r.feasible) scored.push({ id: f.id, score: r.score });
  }
  scored.sort((a, b) => (b.score - a.score) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const nStrong = scored.filter((x) => x.score >= 7.5).length;
  let picks = scored.filter((x) => x.score >= 7.75).slice(0, 10).map((x) => x.id);
  if (drift < -0.02 && nStrong <= 5) picks = [];
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify({ ranked: picks }) + '\n', 'utf8');
  chmodSync(outPath, 0o644);
}

main();
