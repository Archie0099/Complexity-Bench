# Complexity Bench

Complexity Bench measures how the cost of an algorithm grows by running it on bigger and bigger inputs, instead of reading the code and guessing the Big-O. Pick one of 44 algorithms or paste your own JavaScript, and it names the growth class, shows the formula behind it, and says how sure it is.

Live demo: https://archie0099.github.io/Complexity-Bench/

![Complexity Bench demo](docs/demo.gif)

## Features

- **Library:** 44 algorithms in 11 categories, from hash lookups to all permutations. "All shapes" runs one algorithm on random, sorted, reversed and nearly sorted input together, so you can watch quicksort fall from O(n log n) to O(n²).
- **Compare:** race two to six algorithms on identical inputs. They are ranked by growth, and you see where the lead changes hands.
- **Your code:** paste an ordinary function. Loops, calls and the work hidden inside things like `includes()` and `sort()` are counted for you, with nothing to add to the code.
- **The answer:** the class, what doubling n does to the cost, the fitted formula (selection sort comes out as `0.5·n² − 0.5·n`), a forecast, and the other classes it could be.
- **Three measures:** operations, time and memory.
- **Repeatable:** every run has a seed. A shared link repeats the run with the same inputs and the same operation counts on another machine.
- **Keep it:** save runs, copy a link, export CSV or a picture. There are three themes, and it works on a phone.
- **Optional AI explanation:** with your own API key, a model can put the result into words. It never decides the result, and only the measurements are sent, not your code.

## Getting started

Open the live demo, or download `index.html` and open it in a browser. It is one self-contained page that works offline. Nothing you run leaves your machine; the only network request it can make is the optional AI explanation.

## How it works

1. **Count and time separately:** Operations are counted on an instrumented copy of the code. Time is measured on a clean copy with the counters removed, in rounds across all sizes, keeping the fastest repeat.
2. **Fit whole formulas:** Real code has set-up costs and smaller terms, so each class is fitted as a leading term plus up to two smaller ones. Extra terms have to earn their place.
3. **Say how sure it is:** The percentages are checked against thousands of functions whose growth is known in advance. When it says it is at least 90 percent sure, it was wrong about 1 time in 100 in that test.

Everything runs in a Web Worker, so the page stays responsive and Stop always works, even on an infinite loop. The source is plain JavaScript modules with no framework and no dependencies. A short Node script bundles them into the single page.

The measurements against the previous version, including what did not improve, are in [bench/README.md](bench/README.md).

## Limits

- It is evidence, not proof. Code that changes behaviour beyond the largest size you try cannot be caught.
- O(n) and O(n log n) are close. Use a wide range of sizes, and trust the operation count over the clock.
- Some built-in work is not counted, such as comparing long strings. If the clock grows faster than the count, the app tells you.
- In your own code, memory is only tracked if you call `alloc()` and `free()`. Async functions are not supported.
- Only run code you trust, including code that arrives in a shared link. It never runs until you press Run.

## Building from source

```bash
node build/build.mjs    # bundles src/ into index.html, nothing to install
```

## Tests

```bash
node verify.js                          # everything below, and that index.html is up to date
node --test "test/*.test.js"            # 146 logic tests
node --test test/browser/ui.test.mjs    # 33 tests in a real browser (Node 22 and Edge or Chrome)
```
