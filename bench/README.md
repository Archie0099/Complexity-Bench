# Measured against version 2

Both versions did identical tasks, with seeds that were never used for tuning. v2 is commit `996ed7d` of this repository
(`git worktree add ../v2 996ed7d` gives you a copy).
Machine: a Windows laptop with 4 threads, Node 22, Edge 159, December 2026.

## Naming the growth

`node bench/compare.mjs <path-to-v2>`

| | v2 | v3 |
|---|---|---|
| 5,000 made-up cost functions: right class | 40.7% | **84.4%** |
| ... only the classes v2 knows | 69.1% | **88.9%** |
| ... with 5 or more sizes | 40.7% | **94.4%** |
| ... bare textbook curves, 5 or more sizes | 99.1% | 99.2% (no real change) |
| ... wrong although "at least 90% sure" | 38.6% | **0.9%** |
| ... gap between stated and actual confidence | 43.7 points | **1.6 points** |
| ... forecast at 4x the size within 10% | 35.8% | **77.5%** |
| Harder: smaller terms up to 20x the main one | 32.2% | **76.8%** |
| ... wrong although "at least 90% sure" | 48.8% | **3.1%** |
| The "95%" range really contains the exponent | 88.3% | **95.5%** |
| 30 shared library algorithms, 318 runs: right class | 100% | 100% (no change) |
| ... shows a warning although nothing is wrong | 90.3% | **0.3%** |
| 40 ordinary pasted functions: runs at all | 35 | **40** |
| ... right class with no `count()` added | 0 | **39** |

The 40th function is the prime sieve: n log log n, read as n log n.

## The clock

`node bench/browser-timing.mjs` and `node bench/score-timing.mjs`: 34 algorithm and shape pairs, twice, in real
Edge, old and new taking turns, same sizes and seeds.

| | v2 | v3 |
|---|---|---|
| Class from time alone: right | 52 of 68 | 54 of 68 (about the same) |
| ... off by a log factor | 11 | 12 (about the same) |
| ... plainly wrong | 5 | **2** |
| Readings of exactly 0 ms | 22 of 440 | **0** |
| Simple linear loops: error in the measured exponent | 0.116 | **0.021** |
| Total time taken | 114 s | 93 s |

An earlier race, before the last changes, gave 56 and 55 right, 6 and 2 plainly wrong, and 187 s and 208 s. The total
time swings more between runs of this laptop than between versions, so treat speed as **unchanged**.

Both remaining errors are hash-set lookups, which really do get slower in big sets as they outgrow the processor cache.

## How far to trust this

- The made-up functions are a leading term plus smaller ones, which is also how v3's fitter sees the world. That
  favours v3. The library algorithms, pasted functions and clock readings do not have that bias.
- Settings were tuned on the seed `train` only. `final-2` was first used for the table above.
- Files: `synthetic.mjs` (made-up functions), `snippets.mjs` (pasted functions), `compare.mjs`, `browser-timing.mjs`,
  `score-timing.mjs`.
