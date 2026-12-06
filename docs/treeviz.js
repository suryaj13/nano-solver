// The game-tree explosion page: count the public tree, draw it radially, solve the river and
// weight the drawing by how often real play reaches each node.
import { CHANCE, COLLAPSED, DEC, FOLD, SHOW, STREETS, makeCounter, treeSize } from "./core/treesize.js";

const $ = (id) => document.getElementById(id);
const BET_CHIPS = [25, 33, 50, 75, 100, 150, 200], RAISE_CHIPS = [50, 60, 100, 150];
const state = { players: 2, street: 3, bets: new Set([33, 75]), raises: new Set([60]), maxRaises: 2, stack: 100, iso: false };
const POT = 6.5; // single-raised pot entering the flop/turn/river
const BOARD = "Ks 9h 6d 3c 2s";
const RANGES = { // BTN vs BB, same as the solver's reference spot
  oop: "22+,A2s+,K2s+,Q4s+,J6s+,T6s+,96s+,85s+,75s+,64s+,54s,A2o+,K8o+,Q9o+,J9o+,T9o",
  ip: "22+,A2s+,K5s+,Q8s+,J8s+,T8s+,97s+,87s,76s,65s,A5o+,K9o+,QTo+,JTo",
};
let msPerNode = 0.085; // from bench/results.json: 2.37 ms per DCFR iteration over 28 decision nodes (469 vs 346 combos)
let calibrated = false;

// ------------------------------------------------------------------------------ controls ----
function chips(el, list, set, suffix = "") {
  el.innerHTML = list.map((v) => `<button data-v="${v}" class="${set.has(v) ? "on" : ""}">${v}${suffix}</button>`).join("");
  el.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const v = +b.dataset.v;
    if (set.has(v)) { if (set.size > (el.id === "bets" ? 1 : 0)) set.delete(v); } else set.add(v);
    chips(el, list, set, suffix); update();
  };
}
chips($("bets"), BET_CHIPS, state.bets, "%");
chips($("raises"), RAISE_CHIPS, state.raises, "%");
for (const id of ["players", "street"]) $(id).onclick = (e) => {
  const b = e.target.closest("button"); if (!b) return;
  state[id] = +b.dataset.v;
  $(id).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  update();
};
$("maxr").oninput = () => { state.maxRaises = +$("maxr").value; $("maxr-v").textContent = state.maxRaises; update(); };
$("stack").oninput = () => { state.stack = +$("stack").value; $("stack-v").textContent = state.stack; update(); };
$("iso").onchange = () => { state.iso = $("iso").checked; update(); };

function config(over = {}) {
  const s = { ...state, ...over };
  const fr = (set) => [...set].sort((a, b) => a - b).map((x) => x / 100);
  const bets = fr(s.bets);
  return {
    players: s.players, startStreet: s.street, pot: POT, stack: s.street === 0 ? s.stack : s.stack - POT / 2,
    bets: { flop: bets, turn: bets, river: bets }, raises: fr(s.raises), maxRaises: s.maxRaises,
    preflop: { open: [0.75], raises: [1] }, allIn: true, isomorphic: s.iso,
  };
}

// ------------------------------------------------------------------------------ formatting ----
const WORDS = [[1e15, "quadrillion"], [1e12, "trillion"], [1e9, "billion"], [1e6, "million"]];
function big(n) {
  if (n < 1e6) return Math.round(n).toLocaleString();
  if (n >= 1e18) return n.toExponential(2).replace("e+", "×10^");
  const [d, w] = WORDS.find(([d]) => n >= d);
  return (n / d).toFixed(n / d < 10 ? 2 : n / d < 100 ? 1 : 0) + " " + w;
}
function bytes(b) { const u = ["B", "KB", "MB", "GB", "TB", "PB", "EB"]; let i = 0; while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; } return b.toFixed(b < 10 ? 1 : 0) + " " + u[i]; }
function dur(ms) {
  const s = ms / 1000;
  if (s < 1) return ms.toFixed(ms < 10 ? 1 : 0) + " ms";
  if (s < 120) return s.toFixed(1) + " s";
  if (s < 7200) return (s / 60).toFixed(0) + " min";
  if (s < 172800) return (s / 3600).toFixed(1) + " hours";
  if (s < 3.15e7 * 2) return (s / 86400).toFixed(0) + " days";
  return big(s / 3.15e7) + " years";
}

// ------------------------------------------------------------------------------ stats ----
let current = null;
let update = function () {
  const cfg = config();
  const counter = makeCounter(cfg), c = counter.count();
  current = { cfg, counter, c };
  $("s-dec").textContent = big(c.decisions);
  $("s-is").textContent = big(c.infosets);
  const avgA = 3; // typical actions per node in these trees
  $("s-mem").textContent = bytes(c.infosets * avgA * 2 * 4);
  const hands = 400; // the reference ranges are ~400 combos per player
  $("s-time").textContent = dur(c.decisions * msPerNode * (hands / 400));
  $("s-time").title = calibrated ? "calibrated from your solve" : "from the benchmark; solve the river to calibrate on this machine";
  // by street
  const maxLog = Math.log10(Math.max(10, ...c.dec));
  $("bystreet").innerHTML = c.dec.map((d, i) => (i < cfg.startStreet ? "" : `<div class="b"><span>${STREETS[i]}</span><div><div class="t ${state.players === 3 ? "p3" : ""}" style="width:${d > 0 ? Math.max(2, (Math.log10(d + 1) / maxLog) * 100) : 0}%"></div></div><span class="v">${big(d)}</span></div>`)).join("") +
    (cfg.startStreet < 3 ? `<div class="note">Each street is roughly <b>${big(c.dec[3] / Math.max(1, c.dec[2]))}×</b> the one before it: the betting tree, times ~48 cards.</div>` : "");
  multTable();
  $("lg3").style.display = state.players === 3 ? "" : "none";
  const canSolve = state.players === 2 && state.street === 3;
  $("solve").disabled = !canSolve || solving;
  $("solvepill").textContent = canSolve ? "river · heads-up" : "switch to heads-up river";
  if (!canSolve && !solving) $("solvestat").textContent = "The browser solver handles heads-up river trees. Pick heads-up + river to solve.";
  else if (!solving) $("solvestat").textContent = "";
  reach = null;
  draw(true);
};

function multTable() {
  const base = { street: 1 };
  const rows = [["these settings (from the flop)", base]];
  const nextBet = BET_CHIPS.find((b) => !state.bets.has(b));
  if (nextBet) rows.push([`+ one more bet size (${nextBet}%)`, { ...base, bets: new Set([...state.bets, nextBet]) }]);
  rows.push(["+ one more raise allowed", { ...base, maxRaises: state.maxRaises + 1 }]);
  rows.push([state.players === 2 ? "3 players instead of 2" : "2 players instead of 3", { ...base, players: 5 - state.players }]);
  rows.push(["start preflop instead", { ...base, street: 0 }]);
  const baseN = treeSize(config(base)).decisions;
  $("mult").innerHTML = `<tr><th></th><th>decision nodes</th><th>×</th></tr>` + rows.map(([name, over], i) => {
    const n = i === 0 ? baseN : treeSize(config(over)).decisions;
    return `<tr><td style="font-family:inherit">${name}</td><td>${big(n)}</td><td>${i === 0 ? "" : n >= baseN ? (n / baseN).toFixed(n / baseN < 10 ? 1 : 0) + "×" : "÷" + (baseN / n).toFixed(baseN / n < 10 ? 1 : 0)}</td></tr>`;
  }).join("");
}

// ------------------------------------------------------------------------------ drawing ----
const cv = $("tree"), ctx = cv.getContext("2d");
let layout = null, reveal = 0, animStart = 0, reach = null, hover = null;
const view = { k: 1, x: 0, y: 0 }; // zoom and pan, in canvas pixels
function fitCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
}
// everything is laid out on a circle that fits the shorter side; u scales strokes and type
function geo() {
  const W = cv.width, H = cv.height, m = Math.min(W, H), u = m / 1400;
  const R = m / 2 - 64 * u, r0 = 18 * u;
  // on a wide stage the tree sits right of centre so the headline count has room
  return { W, H, cx: W / H > 1.35 ? W * 0.56 : W / 2, cy: H / 2 - 22 * u, R, r0, u, ring: (R - r0) / Math.max(1, layout.maxDepth) };
}

function buildLayout() {
  const { counter, cfg } = current;
  const budget = cfg.startStreet === 3 ? 6000 : 9000;
  const { root } = counter.build(budget, cfg.startStreet === 3 ? 1 : cfg.startStreet === 2 ? 3 : 2, cfg.startStreet === 0 ? [0, 3, 3, 4] : cfg.startStreet === 1 && cfg.players === 3 ? [0, 0, 5, 8] : null);
  const nodes = [];
  let maxDepth = 0;
  // display weight: every drawn ending gets the same room; a bundle of hidden branches gets a
  // little more than one drawn sibling (its true size is printed on it instead)
  const dw = (n) => {
    if (!n.children?.length) return (n.dw = n.type === COLLAPSED ? 1 : 1);
    const kids = n.children.map(dw);
    if (n.type === CHANCE) {
      const drawn = n.children.filter((c) => c.type !== COLLAPSED), avg = drawn.length ? drawn.reduce((t, c) => t + c.dw, 0) / drawn.length : 1;
      n.children.forEach((c) => { if (c.type === COLLAPSED) c.dw = avg * 1.4; });
    } else n.children.forEach((c) => { if (c.type === COLLAPSED) c.dw = Math.max(1, c.dw); });
    return (n.dw = n.children.reduce((t, c) => t + c.dw, 0)) || kids.length;
  };
  dw(root);
  const place = (n, a0, a1, depth, parent, label) => {
    n.a0 = a0; n.a1 = a1; n.a = (a0 + a1) / 2; n.depth = depth; n.parent = parent; n.label = label;
    nodes.push(n); maxDepth = Math.max(maxDepth, depth);
    if (!n.children?.length) return;
    const tot = n.children.reduce((t, c) => t + c.dw, 0);
    let a = a0;
    n.children.forEach((c, i) => {
      const span = (a1 - a0) * (c.dw / tot);
      const lbl = n.type === DEC ? n.labels[i] : n.type === CHANCE ? `deal ${STREETS[c.street]} card` : "";
      place(c, a, a + span, depth + 1, n, lbl);
      a += span;
    });
  };
  place(root, -Math.PI / 2, Math.PI * 1.5, 0, null, "start");
  return { root, nodes, maxDepth };
}

const COLORS = { p: ["#6ea8ff", "#ff9f6e", "#c58cff"], chance: "#ffd479", fold: "#ff6b6b", show: "#3fb950" };
function nodeColor(n) {
  if (n.type === DEC) return COLORS.p[state.players === 2 ? (n.player === 0 ? 0 : 1) : n.player];
  if (n.type === CHANCE) return COLORS.chance;
  if (n.type === FOLD) return COLORS.fold;
  if (n.type === SHOW) return COLORS.show;
  return "#5b4a1f";
}

let counterFrom = 1, counterShown = 1;
function draw(rebuild) {
  if (rebuild) {
    counterFrom = counterShown; counterShown = current.c.decisions;
    fitCanvas(); layout = buildLayout(); animStart = performance.now(); reveal = 0; attachSolverIds();
  }
  cancelAnimationFrame(draw._raf);
  const frame = () => {
    const el = performance.now() - animStart;
    reveal = Math.min(layout.maxDepth + 1, (el / 2200) * (layout.maxDepth + 1));
    paint();
    const total = current.c.decisions, t = Math.min(1, el / 1500), e = 1 - Math.pow(1 - t, 3);
    const from = Math.max(1, counterFrom), shown = t >= 1 ? total : Math.exp(Math.log(from) + (Math.log(Math.max(1, total)) - Math.log(from)) * e);
    $("ov-n").textContent = big(shown);
    $("ov-k").textContent = `decisions a solver must hold a strategy for, ${state.players === 2 ? "heads-up" : "three players"}, starting on the ${STREETS[state.street]}`;
    if (reveal < layout.maxDepth + 1) draw._raf = requestAnimationFrame(frame);
  };
  frame();
}

function paint() {
  const { W, H, cx, cy, R, r0, ring, u } = geo();
  const pos = (n) => { const r = r0 + n.depth * ring; return [cx + Math.cos(n.a) * r, cy + Math.sin(n.a) * r]; };
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.setTransform(view.k, 0, 0, view.k, view.x, view.y);
  // depth rings: one faint circle per action, so distance from the centre reads as "how deep"
  ctx.lineWidth = 1 * u; ctx.strokeStyle = "rgba(255,255,255,0.035)";
  for (let d = 1; d <= layout.maxDepth; d++) { ctx.beginPath(); ctx.arc(cx, cy, r0 + d * ring, 0, 7); ctx.stroke(); }
  // collapsed mass first (beneath everything)
  for (const n of layout.nodes) {
    if (n.type !== COLLAPSED || n.depth > reveal) continue;
    const rIn = r0 + (n.depth - 0.5) * ring, alpha = Math.min(1, reveal - n.depth + 0.6);
    const g = ctx.createRadialGradient(cx, cy, rIn, cx, cy, R);
    g.addColorStop(0, `rgba(255,212,121,${0.2 * alpha})`); g.addColorStop(1, `rgba(110,168,255,${0.04 * alpha})`);
    ctx.beginPath(); ctx.arc(cx, cy, R, n.a0, n.a1); ctx.arc(cx, cy, rIn, n.a1, n.a0, true); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
    // one faint ray per hidden card (capped)
    const [px, py] = pos(n.parent);
    const rays = Math.min(n.hidden, 240), span = n.a1 - n.a0;
    ctx.strokeStyle = `rgba(255,212,121,${0.3 * alpha})`; ctx.lineWidth = 1 * u;
    ctx.beginPath();
    for (let k = 0; k < rays; k++) { const a = n.a0 + span * (k + 0.5) / rays; ctx.moveTo(px, py); ctx.lineTo(cx + Math.cos(a) * (rIn + ring * 0.6), cy + Math.sin(a) * (rIn + ring * 0.6)); }
    ctx.stroke();
  }
  // edges: a soft additive halo near the root, then the lines themselves
  ctx.lineCap = "round";
  for (const pass of [0, 1]) for (const n of layout.nodes) {
    if (!n.parent || n.type === COLLAPSED || n.depth > reveal) continue;
    if (pass === 0 && n.depth > 4 && !reach) continue; // the soft halo only where there is room for it
    ctx.globalCompositeOperation = pass === 0 ? "lighter" : "source-over";
    const t = Math.min(1, reveal - n.depth + 1);
    const [x1, y1] = pos(n.parent), [x2, y2] = pos(n);
    const rp = r0 + n.parent.depth * ring;
    const mx = cx + Math.cos(n.a) * rp, my = cy + Math.sin(n.a) * rp; // elbow: swing out along the parent ring, then go radial
    let alpha = Math.max(0.42, 0.85 - n.depth * 0.06), width = Math.max(0.9, 4.2 - n.depth * 0.6);
    if (reach && n.sid != null) { const p = reach[n.sid]; alpha = 0.05 + 0.95 * Math.sqrt(p); width = 0.6 + 9 * Math.sqrt(p); }
    else if (reach) alpha = 0.12;
    ctx.strokeStyle = hexA(nodeColor(n.parent.type === DEC ? n.parent : n), (pass === 0 ? 0.13 : alpha) * t);
    ctx.lineWidth = (pass === 0 ? width * 4.5 : width) * u;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(mx, my, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t); ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";
  // nodes
  for (const n of layout.nodes) {
    if (n.type === COLLAPSED || n.depth > reveal - 0.3) continue;
    const [x, y] = pos(n);
    let r = (n.type === DEC ? (n.depth < 3 ? 7 : 3.6) : n.type === CHANCE ? 5.5 : 2.6) * u;
    let a = 1;
    if (reach && n.sid != null) { a = 0.25 + 0.75 * Math.sqrt(reach[n.sid]); r *= 0.7 + 0.7 * Math.sqrt(reach[n.sid]); }
    if (n.type === DEC && n.depth < 4) { ctx.fillStyle = hexA(nodeColor(n), 0.16 * a); ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, 7); ctx.fill(); }
    ctx.fillStyle = hexA(nodeColor(n), a);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    if (n === hover) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 2 * u; ctx.stroke(); }
  }
  // labels on collapsed wedges + chance fans
  const f1 = `600 ${19 * u}px "IBM Plex Sans", system-ui`, f2 = `400 ${16 * u}px "IBM Plex Sans", system-ui`;
  ctx.textAlign = "center";
  for (const n of layout.nodes) {
    if (n.type !== COLLAPSED || n.depth > reveal || n.a1 - n.a0 < 0.1 || n.depth > 3) continue;
    const r = Math.min(R - 30 * u, r0 + (n.depth + 1.2) * ring), x = cx + Math.cos(n.a) * r, y = cy + Math.sin(n.a) * r;
    ctx.font = f1; ctx.fillStyle = "#ffd479"; ctx.fillText(`+${big(n.hidden)} more ${n.hidden > 1 ? STREETS[n.street] + " cards" : "branch"}`, x, y);
    ctx.font = f2; ctx.fillStyle = "#a3a3a3"; ctx.fillText(`${big(n.decisions)} decisions not drawn`, x, y + 22 * u);
  }
  // root
  ctx.fillStyle = "rgba(255,255,255,0.18)"; ctx.beginPath(); ctx.arc(cx, cy, 20 * u, 0, 7); ctx.fill();
  ctx.fillStyle = "#f5f5f5"; ctx.beginPath(); ctx.arc(cx, cy, 9 * u, 0, 7); ctx.fill();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`; }

// hover, zoom (wheel) and pan (drag); double-click resets the view
const toCanvas = (e) => { const r = cv.getBoundingClientRect(), k = cv.width / r.width; return [((e.clientX - r.left) * k - view.x) / view.k, ((e.clientY - r.top) * k - view.y) / view.k, k]; };
let drag = null;
cv.addEventListener("mousedown", (e) => { drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; cv.style.cursor = "grabbing"; });
window.addEventListener("mouseup", () => { drag = null; cv.style.cursor = ""; });
cv.addEventListener("wheel", (e) => {
  if (!layout) return;
  e.preventDefault();
  const r = cv.getBoundingClientRect(), k = cv.width / r.width, px = (e.clientX - r.left) * k, py = (e.clientY - r.top) * k;
  const z = Math.max(1, Math.min(12, view.k * Math.exp(-e.deltaY * 0.0015)));
  view.x = px - ((px - view.x) / view.k) * z; view.y = py - ((py - view.y) / view.k) * z; view.k = z;
  if (z === 1) { view.x = 0; view.y = 0; }
  paint();
}, { passive: false });
cv.addEventListener("dblclick", () => { view.k = 1; view.x = 0; view.y = 0; paint(); });
cv.addEventListener("mousemove", (e) => {
  if (!layout) return;
  if (drag) { const k = cv.width / cv.getBoundingClientRect().width; view.x = drag.vx + (e.clientX - drag.x) * k; view.y = drag.vy + (e.clientY - drag.y) * k; paint(); return; }
  const [x, y, k] = toCanvas(e), { cx, cy, r0, ring } = geo();
  let best = null, bd = (14 * k) / view.k;
  for (const n of layout.nodes) {
    if (n.type === COLLAPSED) continue;
    const rr = r0 + n.depth * ring, px = cx + Math.cos(n.a) * rr, py = cy + Math.sin(n.a) * rr, d = Math.hypot(px - x, py - y);
    if (d < bd) { bd = d; best = n; }
  }
  if (best !== hover) { hover = best; paint(); }
  const tip = $("tip");
  if (!best) { tip.style.display = "none"; return; }
  const seq = []; for (let n = best; n.parent; n = n.parent) seq.unshift(n.label);
  const what = best.type === DEC ? `player ${state.players === 2 ? (best.player === 0 ? 1 : 2) : best.player + 1} to act, ${best.labels.length} options` : best.type === CHANCE ? `deal the ${STREETS[best.street]}: ${best.K.toLocaleString()} possible cards` : best.type === FOLD ? "someone folds: hand over" : best.runout ? "all-in: the cards just run out" : "showdown";
  tip.innerHTML = `<div style="color:#f5f5f5">${seq.length ? seq.join(" → ") : "start of the " + STREETS[state.street]}</div><div style="color:#a3a3a3;margin-top:3px">${what}</div>${best.type === DEC || best.type === CHANCE ? `<div style="color:#ffd479;margin-top:3px">${big(best.w)} ways the hand can end below here</div>` : ""}${reach && best.sid != null ? `<div style="color:#7ee2b8;margin-top:3px">reached ${(reach[best.sid] * 100).toFixed(2)}% of the time at equilibrium</div>` : ""}`;
  const box = cv.parentElement.getBoundingClientRect();
  tip.style.display = "block"; tip.style.left = Math.min(e.clientX - box.left + 14, box.width - 310) + "px"; tip.style.top = (e.clientY - box.top + 14) + "px";
});
cv.addEventListener("mouseleave", () => { hover = null; $("tip").style.display = "none"; if (layout) paint(); });
window.addEventListener("resize", () => { if (layout) { fitCanvas(); paint(); } });

// ------------------------------------------------------------------------------ solving ----
let worker = null, solving = false, solverTree = null;
function attachSolverIds() {
  if (!solverTree || !layout) return;
  // walk both trees in parallel by action index: same generator rules, same order
  const walk = (n, sid) => {
    n.sid = sid;
    const s = solverTree[sid];
    if (n.type !== DEC || !s?.children) return;
    n.children.forEach((c, i) => { if (s.children[i] != null) walk(c, s.children[i]); });
  };
  walk(layout.root, 0);
}
$("solve").onclick = () => {
  if (worker) worker.terminate();
  worker = new Worker("worker.js", { type: "module" });
  worker.onerror = (e) => { $("solvestat").textContent = "worker error: " + (e.message || "failed to load"); solving = false; };
  const cfg = config();
  const bets = cfg.bets.river;
  solving = true; $("solve").disabled = true; solverTree = null; reach = null;
  worker.onmessage = (e) => { try { onSolveMsg(e.data); } catch (err) { $("solvestat").textContent = "ui error: " + err.message; console.error(err); } };
  function onSolveMsg(m) {
    if (m.type === "ready") { solverTree = m.tree; attachSolverIds(); return; }
    if (m.type === "error") { $("solvestat").textContent = "error: " + m.message; solving = false; $("solve").disabled = false; return; }
    if (m.reach) { reach = m.reach; paint(); }
    $("solvestat").innerHTML = `iteration ${m.t} · exploitability ${m.expl?.toFixed(2)}% pot`;
    if (m.type === "done") {
      solving = false; $("solve").disabled = false;
      const dec = solverTree.filter((n) => n.type === 0).length;
      msPerNode = m.busyMs / Math.max(1, m.t) / dec; calibrated = true;
      const term = solverTree.map((n, i) => [n, i]).filter(([n]) => n.type !== 0).map(([, i]) => reach[i]).sort((a, b) => b - a);
      let acc = 0, k = 0; const tot = term.reduce((a, b) => a + b, 0);
      while (acc < 0.99 * tot && k < term.length) acc += term[k++];
      const rare = term.filter((p) => p < 0.01).length;
      update(); reach = m.reach; paint();
      $("solvestat").innerHTML = `solved: ${m.t} iterations, ${(m.busyMs / 1000).toFixed(2)}s, within ${m.expl.toFixed(2)}% of pot.<br><b style="color:#7ee2b8">${k} of ${term.length} endings carry 99% of the play</b>; ${rare} are reached less than 1% of the time.<br>Timing on the right is now calibrated to this machine.`;
    }
  }
  worker.postMessage({ type: "solve", reach: true, algorithm: "dcfr", target: 0.3, maxIter: 3000,
    spot: { board: BOARD, oop: RANGES.oop, ip: RANGES.ip, tree: { pot: cfg.pot, stack: cfg.stack, oopBets: bets, ipBets: bets, raises: cfg.raises, maxRaises: cfg.maxRaises, allIn: true } } });
};

// The explosion in five steps. Each one keeps your bet sizes and changes only where the game starts
// (and, last, how many players there are).
const STAGES = [
  { players: 2, street: 3, name: "river" }, { players: 2, street: 2, name: "turn" }, { players: 2, street: 1, name: "flop" },
  { players: 2, street: 0, name: "preflop" }, { players: 3, street: 0, name: "three players" },
];
let playing = null;
function setStage(i) {
  const st = STAGES[i];
  state.players = st.players; state.street = st.street;
  for (const id of ["players", "street"]) $(id).querySelectorAll("button").forEach((b) => b.classList.toggle("on", +b.dataset.v === state[id]));
  view.k = 1; view.x = 0; view.y = 0;
  update();
}
function renderStages() {
  const at = STAGES.findIndex((s) => s.players === state.players && s.street === state.street);
  $("stages").innerHTML = STAGES.map((s, i) => `<button data-i="${i}" class="${i === at ? "on" : ""}" aria-pressed="${i === at}"><b>${s.name}</b><span>${big(treeSize(config(s)).decisions)}</span></button>`).join("");
}
$("stages").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; stopPlay(); setStage(+b.dataset.i); };
function stopPlay() { clearTimeout(playing); playing = null; $("play").textContent = "Play the explosion"; }
$("play").onclick = () => {
  if (playing) return stopPlay();
  $("play").textContent = "Stop";
  const step = (i) => { setStage(i); playing = i + 1 < STAGES.length ? setTimeout(() => step(i + 1), 3400) : (stopPlay(), null); };
  step(0);
};
$("controls").addEventListener("pointerdown", () => playing && stopPlay());
const baseUpdate = update;
update = function () { baseUpdate(); renderStages(); };

update();
// first visit: run the explosion once, unless the visitor asked for less motion
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) setTimeout(() => { if (!playing && state.street === 3 && state.players === 2) $("play").click(); }, 900);
