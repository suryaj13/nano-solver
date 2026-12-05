// nano-solver UI. The solver itself runs in worker.js; this file only draws.
import { COMBOS, RANKS, SUIT_GLYPH, cardStr, gridCell, gridLabel, parseBoard } from "./core/cards.js";
import { parseRange } from "./core/range.js";

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------------- presets ----
const PRESETS = [
  {
    name: "BTN vs BB · single-raised pot", sub: "dry K-high river, 469 vs 346 combos",
    board: "Ks 9h 6d 3c 2s",
    oop: "22+,A2s+,K2s+,Q4s+,J6s+,T6s+,96s+,85s+,75s+,64s+,54s,A2o+,K8o+,Q9o+,J9o+,T9o",
    ip: "22+,A2s+,K5s+,Q8s+,J8s+,T8s+,97s+,87s,76s,65s,A5o+,K9o+,QTo+,JTo",
    pot: 6.5, stack: 47, oopBets: "33,75", ipBets: "33,75,125", raises: "60", maxRaises: 2, allIn: 1,
  },
  {
    name: "3-bet pot · wet board", sub: "flush gets there on the river",
    board: "Jh Th 7c 4h 2d",
    oop: "TT+,AJs+,KQs,KJs,QJs,JTs,T9s,98s,A5s,A4s,AKo,AQo,99,88",
    ip: "22+,ATs+,KTs+,QTs+,J9s+,T9s,98s,87s,76s,65s,AJo+,KQo",
    pot: 22, stack: 78, oopBets: "50,100", ipBets: "50,100", raises: "75", maxRaises: 2, allIn: 1,
  },
  {
    name: "Toy game · bluff ratio", sub: "textbook answer: 1/3 bluffs, call 50%",
    board: "Ks 9s 7h 3d 2c",
    oop: "AA,JT", ip: "KQ",
    pot: 10, stack: 100, oopBets: "100", ipBets: "", raises: "", maxRaises: 0, allIn: 0,
  },
];

const FIELDS = ["board", "oop", "ip", "pot", "stack", "oopBets", "ipBets", "raises", "maxRaises", "allIn"];
function loadPreset(i) {
  const p = PRESETS[i];
  for (const f of FIELDS) $(f).value = p[f];
  document.querySelectorAll(".preset").forEach((b, j) => b.classList.toggle("on", j === i));
  refreshInputs();
}
$("presets").innerHTML = PRESETS.map((p, i) => `<button class="preset" data-i="${i}">${p.name}<small>${p.sub}</small></button>`).join("");
$("presets").onclick = (e) => { const b = e.target.closest(".preset"); if (b) { loadPreset(+b.dataset.i); solve(); } };

// ---------------------------------------------------------------------------- input previews ----
const isRed = (s) => s === "h" || s === "d";
const cardHTML = (c) => { const s = cardStr(c); return `<div class="pc ${isRed(s[1]) ? "r" : ""}">${s[0] === "T" ? "10" : s[0]}<span>${SUIT_GLYPH[s[1]]}</span></div>`; };
const comboHTML = (i) => {
  const [a, b] = COMBOS[i];
  return [b, a].map((c) => { const s = cardStr(c); return `<span style="color:${isRed(s[1]) ? "#ff7a85" : "#e8eef5"}">${s[0]}${SUIT_GLYPH[s[1]]}</span>`; }).join("");
};

function miniGrid(el, text) {
  let w;
  try { w = parseRange(text); } catch { el.innerHTML = ""; return; }
  const on = new Set();
  for (let i = 0; i < 1326; i++) if (w[i] > 0) on.add(gridLabel(i));
  let html = "";
  for (let r = 0; r < 13; r++) for (let c = 0; c < 13; c++) html += `<i class="${on.has(LABELS[r][c]) ? "on" : ""}"></i>`;
  el.innerHTML = html;
}
function refreshInputs() {
  try { $("boardview").innerHTML = parseBoard($("board").value).map(cardHTML).join(""); $("err").textContent = ""; }
  catch (e) { $("boardview").innerHTML = ""; }
  miniGrid($("mini-oop"), $("oop").value);
  miniGrid($("mini-ip"), $("ip").value);
}
["board", "oop", "ip"].forEach((f) => $(f).addEventListener("input", refreshInputs));

// grid labels, Pio layout
const LABELS = Array.from({ length: 13 }, (_, r) => Array.from({ length: 13 }, (_, c) => {
  const hi = RANKS[12 - Math.min(r, c)], lo = RANKS[12 - Math.max(r, c)];
  return r === c ? hi + lo : hi + lo + (c > r ? "s" : "o");
}));

// ------------------------------------------------------------------------------ action colors ----
const C = { check: "#3fb950", fold: "#4c8dff", allin: "#a46bff" };
const BET_SHADES = ["#f2c14e", "#f2a33a", "#f2643a", "#e5397a", "#c42f8f"];
function actionColors(labels) {
  const sized = labels.map((l, i) => ({ l, i, amt: parseFloat(l.split(" ")[1]) })).filter((x) => /^(bet|raise)/.test(x.l));
  sized.sort((a, b) => a.amt - b.amt);
  const out = labels.map((l) => (l.startsWith("check") || l.startsWith("call") ? C.check : l === "fold" ? C.fold : l.startsWith("all-in") ? C.allin : null));
  sized.forEach((x, k) => {
    const t = sized.length === 1 ? 0.5 : k / (sized.length - 1);
    out[x.i] = BET_SHADES[Math.round(1 + t * (BET_SHADES.length - 2))];
  });
  return out;
}

// -------------------------------------------------------------------------------- state ----
let worker = null, tree = null, path = [], last = null, mode = "strategy", selected = null, hovered = null;
let solving = false, paused = false, solveStart = 0;
const runs = []; // convergence curves of previous solves, for comparing algorithms
let cur = null;

function spotFromInputs() {
  const nums = (s) => s.split(/[,\s]+/).filter(Boolean).map((x) => parseFloat(x) / 100);
  return {
    board: $("board").value, oop: $("oop").value, ip: $("ip").value,
    tree: {
      pot: parseFloat($("pot").value), stack: parseFloat($("stack").value),
      oopBets: nums($("oopBets").value), ipBets: nums($("ipBets").value), raises: nums($("raises").value),
      maxRaises: parseInt($("maxRaises").value) || 0, allIn: $("allIn").value === "1",
    },
  };
}

function solve() {
  let spot;
  try {
    spot = spotFromInputs();
    if (parseBoard(spot.board).length !== 5) throw new Error("board needs 5 cards (this solver works river spots)");
  } catch (e) { $("err").textContent = e.message; return; }
  $("err").textContent = "";
  if (worker) worker.terminate();
  worker = new Worker("worker.js", { type: "module" });
  worker.onmessage = onMessage;
  worker.onerror = (e) => { $("err").textContent = e.message || "worker error"; };
  path = []; selected = null; last = null; solving = true; paused = false;
  if (cur && cur.pts.length > 1) { runs.push(cur); if (runs.length > 4) runs.shift(); }
  cur = { alg: $("alg").value, pts: [] };
  worker.postMessage({ type: "solve", spot, algorithm: $("alg").value, watch: $("pace").value === "watch",
    target: parseFloat($("target").value), maxIter: 20000 });
  $("pause").disabled = false; $("step").disabled = false; $("pause").textContent = "pause";
  setStatus("solving");
}

$("solve").onclick = solve;
$("pause").onclick = () => {
  if (!worker) return;
  if (solving && !paused) { worker.postMessage({ type: "pause" }); paused = true; $("pause").textContent = "resume"; setStatus("paused"); }
  else { worker.postMessage({ type: "resume" }); paused = false; solving = true; $("pause").textContent = "pause"; setStatus("solving"); }
};
$("step").onclick = () => {
  if (!worker) return;
  if (!paused) { worker.postMessage({ type: "pause" }); paused = true; $("pause").textContent = "resume"; }
  worker.postMessage({ type: "step" });
  setStatus("stepping");
};
$("pace").onchange = () => worker?.postMessage({ type: "pace", watch: $("pace").value === "watch" });
$("modes").onclick = (e) => {
  const b = e.target.closest("button"); if (!b) return;
  mode = b.dataset.m;
  document.querySelectorAll("#modes button").forEach((x) => x.classList.toggle("on", x === b));
  if (last) render(last);
};

function setStatus(s) {
  const map = { idle: "warn", solving: "", paused: "warn", stepping: "warn", solved: "" };
  $("status").innerHTML = `<span class="pill ${map[s] ?? ""}">${s}</span>`;
}

function onMessage(e) {
  const m = e.data;
  if (m.type === "error") { $("err").textContent = m.message; solving = false; setStatus("idle"); return; }
  if (m.type === "ready") {
    tree = m.tree;
    const s = m.stats;
    $("s-is").textContent = s.infosets.toLocaleString();
    $("s-pairs").textContent = s.pairs.toLocaleString();
    $("treeinfo").innerHTML = `Here: <b>${s.decisions}</b> decisions, <b>${s.terminals}</b> endings, <b>${s.hands[0]}</b> vs <b>${s.hands[1]}</b> combos.`;
    return;
  }
  last = m;
  if (m.expl != null) cur.pts.push([Math.max(m.t, 1), m.expl]);
  if (m.type === "done") { solving = false; setStatus("solved"); $("pause").textContent = "resume"; }
  render(m);
}

// --------------------------------------------------------------------------------- render ----
function render(m) {
  $("s-it").textContent = m.t.toLocaleString();
  $("s-ex").textContent = m.expl == null ? "–" : m.expl < 0.01 ? m.expl.toFixed(3) + "%" : m.expl < 10 ? m.expl.toFixed(2) + "%" : m.expl.toFixed(1) + "%";
  $("s-ips").textContent = m.t > 0 ? Math.round(m.ips).toLocaleString() : "–";
  $("s-ms").textContent = m.busyMs < 1000 ? Math.round(m.busyMs) + " ms" : (m.busyMs / 1000).toFixed(2) + " s";
  const stage = m.t === 0 ? 1 : solving ? 2 : 3;
  document.querySelectorAll("#steps li").forEach((li) => li.classList.toggle("on", +li.dataset.s <= stage && (+li.dataset.s === stage || stage === 3 || +li.dataset.s === 0)));
  drawChart();
  renderCrumbs();
  renderNode(m.view);
}

function nodeAt(p) { let n = tree[0]; for (const a of p) n = tree[n.children[a]]; return n; }

function renderCrumbs() {
  if (!tree) return;
  const parts = [`<span class="crumb ${path.length ? "" : "cur"}" data-d="0">river start</span>`];
  let n = tree[0];
  path.forEach((a, d) => {
    const who = n.player === 0 ? "OOP" : "IP";
    parts.push(`<span style="color:var(--dim)">›</span><span class="crumb ${d === path.length - 1 ? "cur" : ""}" data-d="${d + 1}">${who} <b>${n.actions[a]}</b></span>`);
    n = tree[n.children[a]];
  });
  $("crumbs").innerHTML = parts.join("");
}
$("crumbs").onclick = (e) => {
  const c = e.target.closest(".crumb"); if (!c) return;
  navigate(path.slice(0, +c.dataset.d));
};
function navigate(p) {
  path = p; selected = null;
  worker?.postMessage({ type: "inspect", path });
}

const pct = (x) => (x * 100).toFixed(x > 0.995 || x < 0.005 ? 0 : 1) + "%";
const chips = (x) => (x == null ? "–" : (Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(2)));

// aggregate the actor's combos into the 13x13 hand classes
function aggregate(v) {
  const boardCards = new Set(parseBoard($("board").value));
  const cls = new Map();
  for (const h of v.hands) {
    let g = cls.get(h.g);
    if (!g) cls.set(h.g, (g = { w: 0, s: new Array(v.actions.length).fill(0), ev: 0, eq: 0, rg: new Array(v.actions.length).fill(0), hands: [] }));
    g.w += h.w; g.ev += h.w * h.evt; g.eq += h.w * h.eq; g.hands.push(h);
    h.s.forEach((x, a) => (g.s[a] += h.w * x));
    const cs = currentFromRegret(h.rg);
    cs.forEach((x, a) => (g.rg[a] += h.w * x));
  }
  for (const [label, g] of cls) {
    // how many combos of this class are still possible on this board → fill height
    let possible = 0;
    for (let i = 0; i < 1326; i++) { const [a, b] = COMBOS[i]; if (!boardCards.has(a) && !boardCards.has(b) && gridLabel(i) === label) possible++; }
    g.fill = Math.min(1, g.w / possible);
    g.s = g.s.map((x) => x / g.w); g.rg = g.rg.map((x) => x / g.w); g.ev /= g.w; g.eq /= g.w;
  }
  return cls;
}
function currentFromRegret(rg) {
  const pos = rg.map((x) => Math.max(0, x)), s = pos.reduce((a, b) => a + b, 0);
  return s > 0 ? pos.map((x) => x / s) : rg.map(() => 1 / rg.length);
}

function heat(t) { // 0..1 → blue → slate → mint → gold
  const stops = [[0, [52, 86, 180]], [0.45, [40, 48, 62]], [0.7, [46, 160, 110]], [1, [242, 193, 78]]];
  let i = 0; while (i < stops.length - 2 && t > stops[i + 1][0]) i++;
  const [t0, c0] = stops[i], [t1, c1] = stops[i + 1], u = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
  return `rgb(${c0.map((x, k) => Math.round(x + (c1[k] - x) * u)).join(",")})`;
}

let currentAgg = null, currentView = null;
function renderNode(v) {
  currentView = v;
  if (!v || v.terminal) {
    const n = tree && nodeAt(path);
    const msg = n && n.type === 1 ? `${n.folder === 0 ? "OOP" : "IP"} folds. Hand over.` : "Showdown: best hand wins the pot.";
    $("whohdr").innerHTML = "";
    $("actions").innerHTML = "";
    $("grid").innerHTML = `<div class="terminal" style="grid-column:1/-1">${msg}<br><span style="font-size:12px">use the breadcrumbs above to go back</span></div>`;
    $("legend").innerHTML = ""; $("detail").innerHTML = "";
    return;
  }
  const colors = actionColors(v.actions);
  $("whohdr").innerHTML = `<span class="who ${v.player ? "ip" : "oop"}">${v.player ? "IP" : "OOP"} to act</span>`;
  $("actions").innerHTML = v.actions.map((a, i) => `
    <button class="act" data-a="${i}" style="--c:${colors[i]}">
      <div class="nm"><i></i>${a}</div>
      <div class="st"><b>${pct(v.freq[i])}</b> · EV ${chips(v.actionEV[i])}</div>
      <div class="bar" style="width:${(v.freq[i] * 100).toFixed(1)}%"></div>
    </button>`).join("");

  const agg = aggregate(v);
  currentAgg = agg;
  let evMin = Infinity, evMax = -Infinity;
  for (const g of agg.values()) { evMin = Math.min(evMin, g.ev); evMax = Math.max(evMax, g.ev); }
  let html = "";
  for (let r = 0; r < 13; r++) for (let c = 0; c < 13; c++) {
    const label = LABELS[r][c], g = agg.get(label);
    if (!g) { html += `<div class="cell out" data-l="${label}"><div class="lb">${label}</div></div>`; continue; }
    let fill, sub = "";
    if (mode === "strategy" || mode === "regret") {
      const s = mode === "strategy" ? g.s : g.rg;
      let acc = 0;
      const stops = s.map((x, a) => { const from = acc; acc += x * 100; return `${colors[a]} ${from.toFixed(2)}% ${acc.toFixed(2)}%`; });
      fill = `background:linear-gradient(90deg, ${stops.join(",")})`;
      const top = s.indexOf(Math.max(...s));
      sub = s[top] > 0.995 ? "" : pct(s[top]);
    } else if (mode === "ev") {
      const t = evMax > evMin ? (g.ev - evMin) / (evMax - evMin) : 0.5;
      fill = `background:${heat(t)}`; sub = chips(g.ev);
    } else {
      fill = `background:${heat(g.eq)}`; sub = (g.eq * 100).toFixed(0) + "%";
    }
    const h = Math.max(0.12, g.fill) * 100;
    html += `<div class="cell ${selected === label ? "sel" : ""}" data-l="${label}">
      <div class="fill" style="${fill};top:${(100 - h).toFixed(1)}%"></div>
      <div class="lb">${label}</div><div class="sub">${sub}</div></div>`;
  }
  $("grid").innerHTML = html;

  const legend = mode === "strategy" || mode === "regret"
    ? v.actions.map((a, i) => `<span><i style="background:${colors[i]}"></i>${a}</span>`).join("") +
      `<span style="margin-left:auto">${mode === "regret" ? "what <b>regret matching</b> would play next iteration" : "average strategy · cell height = how much of the class reaches here"}</span>`
    : mode === "ev"
      ? `<span><i style="background:${heat(0)}"></i>${chips(evMin)}</span><span><i style="background:${heat(1)}"></i>${chips(evMax)}</span><span style="margin-left:auto">expected chips won from the river on, playing the strategy</span>`
      : `<span><i style="background:${heat(0)}"></i>0%</span><span><i style="background:${heat(1)}"></i>100%</span><span style="margin-left:auto">showdown equity vs the opponent's range at this node</span>`;
  $("legend").innerHTML = legend;
  renderDetail(selected || hovered || bestExample(agg));
}

function bestExample(agg) { // a mixed hand makes the best story
  let best = null, bestScore = -1;
  for (const [l, g] of agg) { const m = 1 - Math.max(...g.s); const score = m * Math.sqrt(g.w); if (score > bestScore) { bestScore = score; best = l; } }
  return best;
}

$("actions").onclick = (e) => {
  const b = e.target.closest(".act"); if (!b) return;
  navigate([...path, +b.dataset.a]);
};
$("grid").addEventListener("mouseover", (e) => {
  const c = e.target.closest(".cell"); if (!c || !currentAgg?.has(c.dataset.l)) return;
  hovered = c.dataset.l; if (!selected) renderDetail(hovered);
});
$("grid").addEventListener("click", (e) => {
  const c = e.target.closest(".cell"); if (!c) return;
  selected = selected === c.dataset.l ? null : c.dataset.l;
  document.querySelectorAll(".cell").forEach((x) => x.classList.toggle("sel", x.dataset.l === selected));
  renderDetail(selected || c.dataset.l);
});

function renderDetail(label) {
  const v = currentView;
  if (!label || !v || v.terminal || !currentAgg?.has(label)) return;
  const g = currentAgg.get(label), colors = actionColors(v.actions);
  $("detailhdr").innerHTML = `<b style="color:var(--fg)">${label}</b> · ${g.hands.length} combo${g.hands.length > 1 ? "s" : ""}${selected ? " · pinned" : ""}`;
  const hands = [...g.hands].sort((a, b) => b.w - a.w);
  const head = `<tr><th>combo</th><th>reach</th><th>strategy</th>${v.actions.map((a, i) => `<th style="color:${colors[i]}">EV ${a}</th>`).join("")}<th>equity</th><th title="regret matching: play each action in proportion to its positive cumulative regret">next iteration (from regrets)</th></tr>`;
  const rows = hands.map((h) => {
    const bestA = h.ev.indexOf(Math.max(...h.ev));
    return `<tr><td>${comboHTML(h.c)}</td><td>${pct(Math.min(1, h.w))}</td>
      <td><div class="sbar">${h.s.map((x, a) => `<i style="width:${x * 100}%;background:${colors[a]}"></i>`).join("")}</div></td>
      ${h.ev.map((x, a) => `<td style="${a === bestA ? "color:var(--fg);font-weight:700" : "color:var(--muted)"}">${chips(x)}</td>`).join("")}
      <td>${(h.eq * 100).toFixed(1)}%</td>
      <td title="cumulative regrets: ${h.rg.map((x, a) => v.actions[a] + " " + x.toFixed(1)).join(", ")}"><div class="sbar" style="margin-left:auto">${currentFromRegret(h.rg).map((x, a) => `<i style="width:${x * 100}%;background:${colors[a]}"></i>`).join("")}</div></td></tr>`;
  }).join("");
  $("detail").innerHTML = `<table><thead>${head}</thead><tbody>${rows}</tbody></table>`;
  $("why").innerHTML = explain(label, g, v, colors);
}

// one plain-English sentence about why this hand does what it does
function explain(label, g, v, colors) {
  const s = g.s, order = s.map((x, a) => [x, a]).sort((a, b) => b[0] - a[0]);
  const evs = v.actions.map((_, a) => g.hands.reduce((t, h) => t + h.w * h.ev[a], 0) / g.w);
  const name = (a) => `<b style="color:${colors[a]}">${v.actions[a]}</b>`;
  const [top, second] = order;
  const eq = (g.eq * 100).toFixed(0);
  // combos of the same class that play differently: that's card removal at work
  const groups = new Map();
  for (const h of g.hands) { const a = h.s.indexOf(Math.max(...h.s)); if (!groups.has(a)) groups.set(a, []); groups.get(a).push(h); }
  if (groups.size > 1 && g.hands.length > 1) {
    const parts = [...groups].sort((x, y) => y[1].length - x[1].length).map(([a, hs]) =>
      `${hs.slice(0, 3).map((h) => comboHTML(h.c)).join(" ")}${hs.length > 3 ? " …" : ""} mostly ${name(a)}`);
    return `<b>${label}</b> isn't one decision: ${parts.join("; ")}. Same hand ranks, different suits. ` +
      `The suits change which of the opponent's hands are even possible (<b>blockers</b>), so the EVs differ and so does the play. Pin the cell and compare the EV columns.`;
  }
  if (!second || second[0] < 0.04) {
    const alt = evs.map((x, a) => [x, a]).filter(([, a]) => a !== top[1]).sort((a, b) => b[0] - a[0])[0];
    return `<b>${label}</b> (${eq}% equity) is a pure ${name(top[1])}: EV <code>${chips(evs[top[1]])}</code>` +
      (alt ? ` vs <code>${chips(alt[0])}</code> for ${name(alt[1])}. Any time it tried something else, regret pushed it back.` : ".");
  }
  return `<b>${label}</b> (${eq}% equity) <b>mixes</b>: ${name(top[1])} ${pct(top[0])}, ${name(second[1])} ${pct(second[0])}. ` +
    `At equilibrium the EVs are nearly tied (<code>${chips(evs[top[1]])}</code> vs <code>${chips(evs[second[1]])}</code>). ` +
    `That indifference is the point: if it leaned harder either way, the opponent could exploit it.`;
}

// --------------------------------------------------------------------------------- chart ----
const ALG_COLOR = { dcfr: "#7ee2b8", "cfr+": "#f2a33a", cfr: "#4c8dff" };
function drawChart() {
  const cv = $("chart"), dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = 190;
  cv.width = W * dpr; cv.height = H * dpr;
  const ctx = cv.getContext("2d"); ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, W, H);
  const all = [...runs, cur].filter((r) => r && r.pts.length);
  if (!all.length) return;
  const L = 44, R = 10, T = 10, B = 24;
  const maxT = Math.max(10, ...all.flatMap((r) => r.pts.map((p) => p[0])));
  const ys = all.flatMap((r) => r.pts.map((p) => p[1])).filter((y) => y > 0);
  const yHi = Math.pow(10, Math.ceil(Math.log10(Math.max(...ys)))), yLo = Math.pow(10, Math.floor(Math.log10(Math.min(...ys, parseFloat($("target").value)))));
  const x = (t) => L + (Math.log10(t) / Math.log10(maxT)) * (W - L - R);
  const y = (v) => T + (1 - (Math.log10(Math.max(v, yLo)) - Math.log10(yLo)) / (Math.log10(yHi) - Math.log10(yLo))) * (H - T - B);
  ctx.font = "10.5px ui-monospace, Menlo, monospace"; ctx.fillStyle = "#5b6676"; ctx.strokeStyle = "#1e252f"; ctx.lineWidth = 1;
  for (let e = Math.log10(yLo); e <= Math.log10(yHi) + 1e-9; e++) {
    const yy = y(Math.pow(10, e)); ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(W - R, yy); ctx.stroke();
    ctx.textAlign = "right"; ctx.fillText(e >= 0 ? Math.pow(10, e) + "%" : Math.pow(10, e).toFixed(-e) + "%", L - 6, yy + 3);
  }
  for (let e = 0; Math.pow(10, e) <= maxT; e++) { const xx = x(Math.pow(10, e)); ctx.textAlign = "center"; ctx.fillText(Math.pow(10, e).toLocaleString(), xx, H - 8); }
  // target line
  const tgt = parseFloat($("target").value);
  ctx.setLineDash([4, 4]); ctx.strokeStyle = "#7ee2b855"; ctx.beginPath(); ctx.moveTo(L, y(tgt)); ctx.lineTo(W - R, y(tgt)); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = "#7ee2b8aa"; ctx.textAlign = "left"; ctx.fillText("target", L + 4, y(tgt) - 4);
  all.forEach((r, k) => {
    const live = r === cur;
    ctx.strokeStyle = ALG_COLOR[r.alg] + (live ? "" : "66"); ctx.lineWidth = live ? 2.2 : 1.4;
    ctx.beginPath(); r.pts.forEach(([t, v], i) => (i ? ctx.lineTo(x(t), y(v)) : ctx.moveTo(x(t), y(v)))); ctx.stroke();
    if (live) { const [t, v] = r.pts[r.pts.length - 1]; ctx.fillStyle = ALG_COLOR[r.alg]; ctx.beginPath(); ctx.arc(x(t), y(v), 3.5, 0, 7); ctx.fill(); }
  });
  // legend for algorithms shown
  const seen = [...new Set(all.map((r) => r.alg))];
  ctx.textAlign = "right";
  seen.forEach((a, i) => { ctx.fillStyle = ALG_COLOR[a]; ctx.fillText(a.toUpperCase(), W - R - 2, T + 12 + i * 13); });
}
window.addEventListener("resize", drawChart);

// ---------------------------------------------------------------------------------- boot ----
const q = new URLSearchParams(location.search);
loadPreset(Math.min(PRESETS.length - 1, parseInt(q.get("preset") || "0") || 0));
if (q.get("alg")) $("alg").value = q.get("alg");
if (q.get("pace")) $("pace").value = q.get("pace");
solve();
