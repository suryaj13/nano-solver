import test from "node:test";
import assert from "node:assert/strict";
import { buildTree, treeStats } from "../docs/core/tree.js";
import { treeSize } from "../docs/core/treesize.js";

test("river counts match the solver's own tree builder exactly", () => {
  const cfgs = [
    { pot: 6.5, stack: 47, oopBets: [0.33, 0.75], ipBets: [0.33, 0.75, 1.25], raises: [0.6], maxRaises: 2 },
    { pot: 10, stack: 100, oopBets: [1.0], ipBets: [], raises: [], maxRaises: 0, allIn: false },
    { pot: 22, stack: 78, oopBets: [0.5, 1], ipBets: [0.5, 1], raises: [0.75], maxRaises: 3 },
  ];
  for (const c of cfgs) {
    const a = treeStats(buildTree(c));
    const b = treeSize({ players: 2, startStreet: 3, pot: c.pot, stack: c.stack, bets: { river: [c.oopBets, c.ipBets] }, raises: c.raises, maxRaises: c.maxRaises, allIn: c.allIn });
    assert.equal(b.decisions, a.decisions); assert.equal(b.term, a.terminals);
  }
});

test("each street multiplies the tree: betting tree x board cards", () => {
  const base = { players: 2, pot: 6.5, stack: 97, bets: { flop: [0.5], turn: [0.5], river: [0.5] }, raises: [1], maxRaises: 1 };
  const river = treeSize({ ...base, startStreet: 3 }), turn = treeSize({ ...base, startStreet: 2 });
  assert.ok(turn.dec[3] > 40 * turn.dec[2], "48 river cards behind each turn line");
  assert.ok(turn.decisions > 30 * river.decisions);
  const three = treeSize({ ...base, players: 3, startStreet: 3 });
  assert.ok(three.decisions > 3 * river.decisions, "a third player multiplies a single street");
});

test("isomorphic flops shrink the flop chance node 22,100 → 1,755", () => {
  const c = { players: 2, startStreet: 0, pot: 0, stack: 100, bets: { flop: [0.5], turn: [0.5], river: [0.5] }, raises: [1], maxRaises: 1, preflop: { open: [0.75], raises: [1] } };
  const a = treeSize(c), b = treeSize({ ...c, isomorphic: true });
  assert.ok(Math.abs(a.dec[1] / b.dec[1] - 22100 / 1755) < 1e-6);
});
