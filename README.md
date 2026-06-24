# Complexity Bench

Complexity Bench is a local tool that measures how an algorithm scales by running it on growing inputs and fitting the results, instead of reading the code and guessing the Big-O. Deciding an arbitrary program's complexity from its source is undecidable in general, so this watches real behaviour and infers the growth from data.

Live demo: https://archie0099.github.io/Complexity-Bench/

![Complexity Bench demo](docs/demo.gif)

## Features

- **31 algorithms across 8 categories:** arrays, searching, hashing, sorting, recursion, matrices, graphs, strings, and amortized demos.
- **Three measured signals:** a deterministic operation counter (the primary, noise-free signal), wall-clock time (median of repeats with min to max error bars), and peak auxiliary space.
- **Best fit with uncertainty:** the data is fit against O(1) up to O(2 to the n), and the readout names the class, the empirical exponent with a 95 percent confidence interval, model probabilities, the runner-up, and a forecast at a larger size.
- **Input-shape control:** random, sorted, reversed, nearly-sorted, and sparse or dense graphs. The same algorithm visibly changes class, for example insertion sort going from O(n squared) to O(n) on sorted input.
- **Reproducible:** every run is driven by a seed, so results repeat exactly and a share link re-runs to the same numbers on another machine.
- **More to do with a run:** head-to-head comparison, save and load runs, shareable links, CSV and PNG export, and three themes.
- **Optional AI explanations:** add your own Anthropic API key and it explains the measured result in plain language. With no key it uses a built-in explanation instead, and the tool works fully offline either way. The key stays in your browser and is never stored in a saved run, a share link, or the request body.

## Getting started

Open the live demo, or download `index.html` and open it in any modern browser. There is no install and no build step to use it; it is one self-contained page. Nothing you run leaves your machine. The only network request is the optional AI explanation, which you opt into with your own key.

## How it works

The source is a small set of plain JavaScript modules with no framework and no runtime dependencies. A short Node script bundles them into the single `index.html`.

For each candidate complexity model the fit works in log space, where the residual between the measured curve and the model should be flat; the model with the least spread wins. That ranking becomes calibrated class probabilities (AICc), and a seeded bootstrap gives the confidence interval on the exponent. Residual diagnostics flag when growth sits between two named classes or when the smallest sizes are skewing the fit.

Heavy runs go to a Web Worker so the page stays responsive, with a main-thread fallback. The operation counter is deterministic, which is why it is the default signal; wall-clock time is shown too but it wobbles with CPU load and garbage collection.

## Building from source

```bash
node build/build.mjs    # bundles src/ into index.html, no npm install needed
```

## Tests

```bash
node verify.js          # runs the test suite, then checks the built index.html is current
node --test             # the raw test runner (67 tests across engine, analysis, build, ai, and storage)
```
