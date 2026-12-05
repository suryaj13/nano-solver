// Runs the solver off the main thread. Protocol:
//   in:  {type:"solve", spot, algorithm, perTick, target, maxIter} | {type:"inspect", path}
//        | {type:"pause"} | {type:"resume"} | {type:"step"} | {type:"stop"}
//   out: {type:"ready", stats} | {type:"progress", t, expl, ms, ips, view} | {type:"done", ...}
//        | {type:"error", message}
import { gridLabel } from "./core/cards.js";
import { parseBoard } from "./core/cards.js";
import { parseRange } from "./core/range.js";
import { Solver } from "./core/solver.js";
import { DECISION, buildTree, treeStats } from "./core/tree.js";

let solver = null, path = [], paused = false, running = false, cfg = null, t0 = 0, busyMs = 0, lastExpl = null;

function treeOutline(tree) {
  // compact tree for the navigator: id -> {player, actions, children}
  return tree.nodes.map((n) => ({ id: n.id, type: n.type, player: n.player, actions: n.actions?.map((a) => a.label),
    children: n.children?.map((c) => c.id), contrib: n.contrib, folder: n.folder }));
}

function view() {
  const r = solver.inspect(path);
  if (r.node.type !== DECISION) return { terminal: true, nodeId: r.node.id };
  return {
    nodeId: r.node.id, player: r.player, actions: r.actions, freq: r.freq, actionEV: r.actionEV,
    hands: r.hands.map((h) => ({ c: h.combo, g: gridLabel(h.combo), w: h.reach, s: h.strategy, ev: h.ev, evt: h.evTotal, eq: h.equity, rg: h.regret })),
  };
}

// probability that play reaches each node under the current average strategies (range-weighted,
// card removal between the two ranges ignored): used by the tree page to thicken the played lines
function nodeReach() {
  const out = new Float32Array(solver.tree.nodes.length);
  const tot = [0, 1].map((p) => solver.p[p].weight.reduce((a, b) => a + b, 0));
  const walk = (node, r0, r1) => {
    const s0 = r0.reduce((a, b) => a + b, 0) / tot[0], s1 = r1.reduce((a, b) => a + b, 0) / tot[1];
    out[node.id] = s0 * s1;
    if (node.type !== DECISION) return;
    const sigma = solver.average(node), nA = node.actions.length, p = node.player, mine = p ? r1 : r0;
    node.children.forEach((c, a) => {
      const nr = mine.map((x, h) => x * sigma[h * nA + a]);
      walk(c, p ? r0 : nr, p ? nr : r1);
    });
  };
  walk(solver.tree.root, Float64Array.from(solver.p[0].weight), Float64Array.from(solver.p[1].weight));
  return out;
}

function post(type) {
  const ms = performance.now() - t0;
  postMessage({ type, t: solver.t, expl: lastExpl, ms, busyMs, ips: solver.t / (busyMs / 1000 || 1), view: cfg.reach ? null : view(), reach: cfg.reach ? nodeReach() : undefined });
}

function loop() {
  if (!running) return;
  if (paused) { setTimeout(loop, 50); return; }
  const start = performance.now();
  // iterate for ~60ms, then measure + report
  // "watch" pace: a few iterations per frame, speeding up as it goes, so the morph is visible
  const cap = cfg.watch ? Math.max(1, Math.floor(solver.t / 12)) : Infinity;
  let done = 0;
  while (performance.now() - start < 60 && solver.t < cfg.maxIter && done < cap) { solver.iterate(1); done++; }
  busyMs += performance.now() - start;
  lastExpl = solver.exploitability();
  solver.history.push({ t: solver.t, expl: lastExpl, ms: busyMs });
  post("progress");
  if (lastExpl <= cfg.target || solver.t >= cfg.maxIter) { running = false; post("done"); return; }
  setTimeout(loop, cfg.watch ? 70 : 0);
}

onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === "solve") {
      const s = m.spot;
      const tree = buildTree(s.tree);
      solver = new Solver({ board: parseBoard(s.board), tree, ranges: [parseRange(s.oop), parseRange(s.ip)], algorithm: m.algorithm });
      cfg = { watch: !!m.watch, target: m.target ?? 0.2, maxIter: m.maxIter ?? 5000, reach: !!m.reach };
      path = []; paused = !!m.paused; running = true; t0 = performance.now(); busyMs = 0;
      lastExpl = solver.exploitability();
      const stats = treeStats(tree);
      const infosets = tree.nodes.filter((n) => n.type === DECISION).reduce((a, n) => a + solver.p[n.player].n, 0);
      postMessage({ type: "ready", stats: { ...stats, infosets, hands: [solver.p[0].n, solver.p[1].n],
        pairs: Math.round(solver.pairMass) }, tree: treeOutline(tree) });
      post("progress");
      loop();
    } else if (m.type === "inspect") { path = m.path; if (solver) post(running ? "progress" : "done"); }
    else if (m.type === "pause") paused = true;
    else if (m.type === "pace") { if (cfg) cfg.watch = !!m.watch; }
    else if (m.type === "resume") { paused = false; if (!running && solver && solver.t < cfg.maxIter) { running = true; loop(); } }
    else if (m.type === "step") {
      if (!solver) return;
      const start = performance.now();
      solver.iterate(1);
      busyMs += performance.now() - start;
      lastExpl = solver.exploitability();
      solver.history.push({ t: solver.t, expl: lastExpl, ms: busyMs });
      post("progress");
    } else if (m.type === "stop") running = false;
  } catch (err) {
    running = false;
    postMessage({ type: "error", message: err.message });
  }
};
