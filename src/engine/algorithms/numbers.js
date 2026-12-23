// Number algorithms (size axis = the number itself, or its digit count for Karatsuba). They cover growth
// classes nothing else in the library shows: √n, n·log log n, and a genuinely fractional power.

export const numbers = {
  "prime-trial-division": {
    name: "Is it prime? (trial division)", category: "Numbers",
    expected: "O(√n)", expectedKey: "sqrtn", spaceExpected: "O(1)", spaceKey: "1",
    mutates: false, distAware: false, cells: () => 1,
    note: "Tries divisors 2, 3, 4… up to √n. A prime is the worst case (nothing divides it), so the input is the largest prime up to n. (size axis = the number tested).",
    sizes: [10000, 40000, 160000, 640000, 2560000],
    gen(n, dist, rng) {
      const isPrime = (x) => { for (let d = 2; d * d <= x; d++) if (x % d === 0) return false; return x > 1; };
      let p = Math.max(2, n); while (!isPrime(p)) p--;
      return p;
    },
    run(input, { count }) {
      for (let d = 2; d * d <= input; d++) { count(); if (input % d === 0) return false; }
      return input > 1;
    }
  },

  "fast-power": {
    name: "Fast power (repeated squaring)", category: "Numbers",
    expected: "O(log n)", expectedKey: "logn", spaceExpected: "O(1)", spaceKey: "1",
    mutates: false, distAware: false, cells: () => 1,
    note: "Computes 3ⁿ mod 1,000,007 by squaring: one step per binary digit of n, instead of n multiplications. (size axis = the exponent).",
    sizes: [1000, 4000, 16000, 64000, 256000, 1024000],
    gen(n, dist, rng) { return n; },
    run(input, { count }) {
      let e = input, base = 3, result = 1;
      while (e > 0) { count(); if (e % 2 === 1) result = (result * base) % 1000007; base = (base * base) % 1000007; e = Math.floor(e / 2); }
      return result;
    }
  },

  "sieve": {
    name: "Sieve of Eratosthenes", category: "Numbers",
    expected: "O(n log log n)", expectedKey: "nloglogn", spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: false,
    note: "Crosses out the multiples of each prime. The work is n·(1/2 + 1/3 + 1/5 + …), which grows like n log log n: so close to linear that measuring can barely tell.",
    sizes: [1000, 4000, 16000, 64000, 256000, 1024000],
    gen(n, dist, rng) { return n; },
    run(input, { count, alloc, free }) {
      const composite = new Uint8Array(input + 1), primes = []; alloc(input + 1);
      for (let p = 2; p * p <= input; p++) {
        if (composite[p]) continue;
        for (let m = p * p; m <= input; m += p) { count(); composite[m] = 1; }
      }
      for (let i = 2; i <= input; i++) if (!composite[i]) primes.push(i);
      free(input + 1);
      return primes;
    }
  },

  "karatsuba": {
    name: "Karatsuba multiplication", category: "Numbers",
    expected: "O(n^1.58)", expectedKey: "nk", expectedShape: 1.585, spaceExpected: "O(n)", spaceKey: "n",
    mutates: false, distAware: false,
    note: "Multiplies two n-digit numbers with 3 half-size products instead of 4, which turns n² into n^log₂3 ≈ n^1.585. Counts single-digit products. (size axis = digits; powers of two split evenly).",
    sizes: [16, 32, 64, 128, 256, 512, 1024],
    gen(n, dist, rng) { const digits = () => Array.from({ length: n }, () => Math.floor(rng() * 10)); return { a: digits(), b: digits() }; },
    run(input, { count, alloc, free }) {
      // digit arrays, least significant first; returns raw column sums (carrying is a final O(n) sweep)
      function mul(a, b) {
        const n = a.length;
        if (n === 1) { count(); return [a[0] * b[0]]; }
        const h = n >> 1, m = n - h, out = new Array(2 * n - 1).fill(0); alloc(2 * n);
        const lowA = a.slice(0, m), highA = a.slice(m), lowB = b.slice(0, m), highB = b.slice(m);
        const sum = (x, y) => x.map((v, i) => v + (i < y.length ? y[i] : 0));
        const low = mul(lowA, lowB), high = mul(highA, highB), mid = mul(sum(lowA, highA), sum(lowB, highB));
        for (let i = 0; i < low.length; i++) { out[i] += low[i]; mid[i] -= low[i]; }
        for (let i = 0; i < high.length; i++) { out[i + 2 * m] += high[i]; mid[i] -= high[i]; }
        for (let i = 0; i < mid.length; i++) out[i + m] += mid[i];
        free(2 * n);
        return out;
      }
      return mul(input.a, input.b);
    }
  }
};
