// node bench/bench.js  ->  bench/results.json (what the README tables and charts come from)
//
// 1. terminal evaluation: naive O(n^2) hand-vs-hand loops vs the O(n) sorted sweep
// 2. convergence: vanilla CFR vs CFR+ vs Discounted CFR, exploitability per iteration
// 3. time to solve the reference spot to 0.3% of the pot

import { writeFileSync } from "node:fs";
import { parseBoard } from "../docs/core/cards.js";
import { parseRange } from "../docs/core/range.js";
import { Solver } from "../docs/core/solver.js";
import { buildTree, treeStats } from "../docs/core/tree.js";

export const REFERENCE = {
  name: "BTN vs BB single-raised pot, river",
  board: "Ks9h6d3c2s",
  oop: "22+,A2s+,K2s+,Q4s+,J6s+,T6s+,96s+,85s+,75s+,64s+,54s,A2o+,K8o+,Q9o+,J9o+,T9o",
  ip: "22+,A2s+,K5s+,Q8s+,J8s+,T8s+,97s+,87s,76s,65s,A5o+,K9o+,QTo+,JTo",
  tree: { pot: 6.5, stack: 47, oopBets: [0.33, 0.75], ipBets: [0.33, 0.75, 1.25], raises: [0.6], maxRaises: 2 },
};

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

function setup(extra = {}) {
  return { board: parseBoard(REFERENCE.board), tree: buildTree(REFERENCE.tree),
           ranges: [parseRange(REFERENCE.oop), parseRange(REFERENCE.ip)], ...extra };
}

function msPerIter(opts, iters, repeats = 5) {
  const runs = [];
  for (let r = 0; r < repeats; r++) {
    const s = new Solver(setup(opts));
    const t0 = performance.now();
    s.iterate(iters);
    runs.push((performance.now() - t0) / iters);
  }
  return median(runs);
}

const out = { spot: REFERENCE, node: process.version };
const probe = new Solver(setup());
out.hands = [probe.p[0].n, probe.p[1].n];
out.tree = treeStats(probe.tree);

out.terminals = { naive_ms_per_iter: msPerIter({ naiveTerminals: true }, 4, 3), sweep_ms_per_iter: msPerIter({}, 100) };
out.terminals.speedup = out.terminals.naive_ms_per_iter / out.terminals.sweep_ms_per_iter;

out.convergence = {};
for (const alg of ["cfr", "cfr+", "dcfr"]) {
  const s = new Solver(setup({ algorithm: alg }));
  const curve = [];
  for (const it of [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]) { s.iterate(it - s.t); curve.push([it, s.exploitability()]); }
  out.convergence[alg] = curve;
}

out.timeToTarget = {};
for (const alg of ["cfr", "cfr+", "dcfr"]) {
  const s = new Solver(setup({ algorithm: alg }));
  const t0 = performance.now();
  let e = Infinity;
  while (e > 0.3 && s.t < 5000) { s.iterate(10); e = s.exploitability(); }
  out.timeToTarget[alg] = { iterations: s.t, ms: performance.now() - t0, exploitability: e };
}

writeFileSync(new URL("./results.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.log(`${out.hands[0]} vs ${out.hands[1]} combos, ${out.tree.decisions} decision nodes`);
console.log(`terminals: naive ${out.terminals.naive_ms_per_iter.toFixed(1)} ms/iter, sweep ${out.terminals.sweep_ms_per_iter.toFixed(2)} ms/iter (${out.terminals.speedup.toFixed(0)}x)`);
for (const [alg, r] of Object.entries(out.timeToTarget)) console.log(`${alg}: 0.3% pot in ${r.iterations} iters, ${r.ms.toFixed(0)} ms`);
