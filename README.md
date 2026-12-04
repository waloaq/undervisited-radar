# Undervisited Radar

Ranks the Roblox games under 25,000 visits most likely to pass 100,000 visits
within 30 days, from one snapshot JSON.

## Run

```sh
node main.ts <input.json> <output.json>
```

With no arguments it reads the single `*.in` file from `/input` (or
`$MAKEFUN_INPUT_DIR`) and writes `<id>.out` to `/output` (or
`$MAKEFUN_OUTPUT_DIR`), as the grader runs it. Output is
`{"ranked": ["g123", ...]}` — at most 10 ids, or `[]` when no game plausibly
breaks out.

## How it ranks

- **Sustained level**: mean of the last 3 daily visits (a one-day spike doesn't count).
- **Persistent growth**: log-linear slope of daily visits over the game's whole
  observed window (days before release excluded). Steady growers keep growing.
- **Spike-then-fade filter**: a single-day jump over 2.5x never preceded a
  breakout in the 12 practice snapshots (0/257), and a falling last-4-day trend
  is a strong negative.
- **Staying power**: favorites/visits ratio and average session length.
- **Age**: games 15–40 days old break out most; very old games rarely do.
- **Feasibility**: projected 30-day total (capped growth compounded off the
  last-3-day level) must reach 100,000.
- **Adaptive list length**: only games scoring ≥ 7.75 are listed, so quiet
  weeks yield short lists (the score's denominator grows with list length).
- **No-breakout weeks**: when established games' daily visits drift down and
  few games clear the bar, it outputs `[]` — the only passing answer when
  nothing breaks out.

## Dev result

84/100 on the kit's public examples (11/13 pass at bar 0.4; ex1 scores 1.0).
The two misses are quiet weeks (p01: 0.387, p05: 0.286) where the breakouts
include games that were flat at snapshot time. Deterministic (byte-identical
outputs across runs) and ~0.15 s per case, well under the 2 s cap. No
dependencies, no network.
