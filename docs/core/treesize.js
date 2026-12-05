// How big is the poker game tree? Counts (and, within a budget, builds) the public tree for
// 2 or 3 players over any number of streets, with chance nodes for the board cards.
// Sizing rules match tree.js: bets are fractions of the pot, raises are fractions of the pot
// after calling, and anything within 75% of the remaining stack becomes an all-in.
//
// config = { players: 2|3, startStreet: 0..3 (preflop..river), pot, stack,
//            bets: { flop: [..], turn: [..], river: [..] }, raises: [..], maxRaises,
//            preflop: { open: [..], raises: [..] }, allIn: true, isomorphic: false }

export const STREETS = ["preflop", "flop", "turn", "river"];
export const DEC = 0, FOLD = 1, SHOW = 2, CHANCE = 3, COLLAPSED = 4;

// board cards dealt at the start of each street (public tree: hole cards are private)
export function chanceCount(street, isomorphic) {
  if (street === 1) return isomorphic ? 1755 : 22100; // C(52,3) flops, 1,755 after suit isomorphism
  if (street === 2) return 49;
  if (street === 3) return 48;
  return 1;
}
// private hands a player can hold once the street's board is out
export const combosAt = (street) => [1326, 1176, 1128, 1081][street];

const r2 = (x) => Math.round(x * 100) / 100;

// seat order: postflop the first seat acts first; preflop the button (HU) / UTG (3-way) does
function order(n, street) {
  if (n === 2) return street === 0 ? [1, 0] : [0, 1]; // seat 0 = BB (OOP), seat 1 = BTN/SB
  return street === 0 ? [2, 0, 1] : [0, 1, 2]; // seats 0=SB 1=BB 2=BTN
}

export function makeCounter(config) {
  const n = config.players;
  const memo = new Map();
  const zero = () => ({ dec: [0, 0, 0, 0], term: 0, chance: 0, fold: 0, show: 0, allinRunout: 0 });
  const add = (a, b, k = 1) => { for (let s = 0; s < 4; s++) a.dec[s] += b.dec[s] * k; a.term += b.term * k; a.chance += b.chance * k; a.fold += b.fold * k; a.show += b.show * k; a.allinRunout += b.allinRunout * k; };

  const sizesFor = (street, seat, facing) => {
    if (street === 0) return facing ? config.preflop?.raises ?? [1] : config.preflop?.open ?? [1];
    if (facing) return config.raises ?? [1];
    const b = config.bets?.[STREETS[street]] ?? [0.75];
    return Array.isArray(b[0]) ? b[seat] ?? b[0] : b; // per-seat sizes, e.g. HU river [[oop..],[ip..]]
  };

  // start a betting round
  function street(st, pot, stacks, folded, blinds) {
    const contrib = new Array(n).fill(0);
    if (blinds) blinds.forEach(([seat, amt]) => { contrib[seat] = amt; });
    const ord = order(n, st);
    const active = ord.filter((s) => !folded[s]);
    const canAct = active.filter((s) => stacks[s] - contrib[s] > 0);
    if (active.length < 2 || canAct.length < 1) return null;
    const pending = new Set(canAct);
    const first = canAct[0];
    const raises = blinds ? 1 : 0;
    return { st, pot, stacks, folded, contrib, toAct: first, pending, raises, ord };
  }

  function key(s) { return [s.st, s.pot, s.stacks.join(","), s.folded.map(Number).join(""), s.contrib.join(","), s.toAct, [...s.pending].sort().join(""), s.raises].join("|"); }

  // children of a decision state: [{label, kind, next}] where kind = "dec" | "fold" | "close"
  function actions(s) {
    const p = s.toAct, out = [];
    const maxC = Math.max(...s.contrib), toCall = r2(maxC - s.contrib[p]);
    const potNow = r2(s.pot + s.contrib.reduce((a, b) => a + b, 0));
    const behind = r2(s.stacks[p] - s.contrib[p]);
    const others = s.ord.filter((q) => q !== p && !s.folded[q]);
    const step = (contrib, folded, raisedBy, label, isRaise = false) => {
      const pending = new Set(s.pending); pending.delete(p);
      const nf = folded ?? s.folded;
      const live = s.ord.filter((q) => !nf[q]);
      if (raisedBy != null) for (const q of live) if (q !== p && s.stacks[q] - contrib[q] > 0) pending.add(q);
      for (const q of [...pending]) if (nf[q] || s.stacks[q] - contrib[q] <= 0) pending.delete(q);
      if (live.length === 1) return { label, kind: "fold" };
      // everyone left has matched (or is all-in)
      if (!pending.size) return { label, kind: "close", contrib, folded: nf };
      const nextP = nextToAct(s.ord, p, pending);
      return { label, kind: "dec", next: { ...s, contrib, folded: nf, toAct: nextP, pending, raises: isRaise ? s.raises + 1 : s.raises } };
    };
    const sizes = (fracs, base) => {
      const set = new Set();
      for (const f of fracs) { let amt = r2(f * base); if (amt >= behind * 0.75) amt = behind; if (amt > 0) set.add(Math.min(amt, behind)); }
      if (config.allIn !== false && behind > 0) set.add(behind);
      return [...set].sort((a, b) => a - b);
    };
    if (toCall <= 0) {
      out.push(step([...s.contrib], null, null, "check"));
      for (const amt of sizes(sizesFor(s.st, p, false), potNow)) {
        const c = [...s.contrib]; c[p] = r2(c[p] + amt);
        out.push(step(c, null, true, amt === behind ? `all-in ${amt}` : `bet ${amt}`));
      }
    } else {
      const f = [...s.folded]; f[p] = true;
      out.push(step([...s.contrib], f, null, "fold"));
      const callAmt = Math.min(toCall, behind);
      const c = [...s.contrib]; c[p] = r2(c[p] + callAmt);
      out.push(step(c, null, null, `call ${callAmt}`));
      const someoneBehind = others.some((q) => s.stacks[q] - s.contrib[q] > 0);
      if (s.raises < (config.maxRaises ?? 2) + (s.st === 0 ? 1 : 0) && behind > toCall && someoneBehind) {
        const potAfterCall = r2(potNow + toCall);
        for (const extra of sizes(sizesFor(s.st, p, true), potAfterCall).map((x) => r2(x + toCall))) {
          const total = Math.min(extra, behind);
          if (total <= toCall) continue;
          const r = [...s.contrib]; r[p] = r2(r[p] + total);
          out.push(step(r, null, true, total === behind ? `all-in ${total}` : `raise ${r[p]}`, true));
        }
      }
    }
    // dedupe by label (two sizes capped to the same all-in)
    const seen = new Set();
    return out.filter((a) => (seen.has(a.label) ? false : (seen.add(a.label), true)));
  }
  function nextToAct(ord, p, pending) {
    const i = ord.indexOf(p);
    for (let k = 1; k <= ord.length; k++) { const q = ord[(i + k) % ord.length]; if (pending.has(q)) return q; }
    return [...pending][0];
  }

  // what happens when a betting round closes: showdown, all-in runout, or deal the next street
  function afterClose(s, contrib, folded) {
    const put = contrib.reduce((a, b) => a + b, 0), pot = r2(s.pot + put);
    const stacks = s.stacks.map((x, i) => r2(x - contrib[i]));
    const live = s.ord.filter((q) => !folded[q]);
    const canAct = live.filter((q) => stacks[q] > 0);
    if (s.st === 3) return { kind: "show" };
    if (canAct.length < 2) return { kind: "runout" }; // no more decisions: cards just roll out
    return { kind: "chance", st: s.st + 1, pot, stacks, folded };
  }

  function countDecision(s) {
    const k = key(s);
    if (memo.has(k)) return memo.get(k);
    const res = zero();
    res.dec[s.st] = 1;
    for (const a of actions(s)) {
      if (a.kind === "fold") { res.term++; res.fold++; continue; }
      if (a.kind === "dec") { add(res, countDecision(a.next)); continue; }
      const nx = afterClose(s, a.contrib, a.folded);
      if (nx.kind === "show") { res.term++; res.show++; }
      else if (nx.kind === "runout") { res.term++; res.allinRunout++; }
      else add(res, countChance(nx.st, nx.pot, nx.stacks, nx.folded));
    }
    memo.set(k, res);
    return res;
  }
  function countChance(st, pot, stacks, folded) {
    const sub = street(st, pot, stacks, folded);
    const K = chanceCount(st, config.isomorphic);
    const res = zero(); res.chance = 1;
    if (!sub) { res.term += K; return res; }
    add(res, countDecision(sub), K);
    return res;
  }

  function rootState() {
    const st = config.startStreet ?? 3;
    const stacks = new Array(n).fill(config.stack);
    const folded = new Array(n).fill(false);
    if (st === 0) {
      const blinds = n === 2 ? [[1, 0.5], [0, 1]] : [[0, 0.5], [1, 1]];
      return street(0, 0, stacks, folded, blinds);
    }
    return street(st, config.pot, stacks, folded);
  }

  function count() {
    const s = rootState();
    const st = config.startStreet ?? 3;
    const res = st >= 2 || st === 0 ? countDecision(s) : countDecision(s); // flop start: the flop is given
    const infosets = res.dec.reduce((t, d, i) => t + d * combosAt(i), 0);
    return { ...res, decisions: res.dec.reduce((a, b) => a + b, 0), infosets, states: memo.size };
  }

  // Build an explicit tree for drawing, up to `budget` nodes. Chance nodes expand `fan` children
  // fully; the rest are summarized by one COLLAPSED node carrying their true size.
  function build(budget = 4000, fan = 3, perStreet = null) {
    let made = 0;
    const expanded = [0, 0, 0, 0]; // chance nodes expanded so far, per street (perStreet caps it)
    const node = (o) => { made++; return o; };
    const leafW = (c) => Math.max(1, c.term);
    function dec(s) {
      const c = countDecision(s);
      const nd = node({ type: DEC, player: s.toAct, street: s.st, w: leafW(c), children: [], labels: [] });
      for (const a of actions(s)) {
        nd.labels.push(a.label);
        if (a.kind === "fold") { nd.children.push(node({ type: FOLD, street: s.st, w: 1 })); continue; }
        if (a.kind === "dec") { nd.children.push(made < budget ? dec(a.next) : collapsed(countDecision(a.next), s.st)); continue; }
        const nx = afterClose(s, a.contrib, a.folded);
        if (nx.kind === "show" || nx.kind === "runout") { nd.children.push(node({ type: SHOW, street: s.st, w: 1, runout: nx.kind === "runout" })); continue; }
        nd.children.push(chance(nx));
      }
      return nd;
    }
    function chance(nx) {
      const K = chanceCount(nx.st, config.isomorphic), sub = street(nx.st, nx.pot, nx.stacks, nx.folded);
      const c = countChance(nx.st, nx.pot, nx.stacks, nx.folded);
      const nd = node({ type: CHANCE, street: nx.st, K, w: Math.max(1, c.term), children: [] });
      if (!sub) return nd;
      const per = countDecision(sub);
      const allowed = !perStreet || expanded[nx.st] < (perStreet[nx.st] ?? Infinity);
      const expand = Math.min(K, made < budget && allowed ? fan : 0);
      if (expand) expanded[nx.st]++;
      for (let i = 0; i < expand; i++) nd.children.push(made < budget ? dec(sub) : collapsed(per, nx.st));
      if (K > expand) nd.children.push(node({ type: COLLAPSED, street: nx.st, w: Math.max(1, per.term) * (K - expand), hidden: K - expand, decisions: per.dec.reduce((a, b) => a + b, 0) * (K - expand) }));
      return nd;
    }
    function collapsed(c, st) { return node({ type: COLLAPSED, street: st, w: Math.max(1, c.term), hidden: 1, decisions: c.dec.reduce((a, b) => a + b, 0) }); }
    const root = dec(rootState());
    return { root, made };
  }

  return { count, build, rootState };
}

export function treeSize(config) { return makeCounter(config).count(); }
