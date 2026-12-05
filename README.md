# nano-solver

**Watch a computer solve poker.** A counterfactual-regret-minimization (CFR) river solver in plain JavaScript. It runs in your browser, on your machine, and draws every step: the strategy for 1,000+ hands morphing toward a Nash equilibrium, the EV of every action for every combo, and the regrets driving it.

**[▶ open the live solver](https://suryaj13.github.io/nano-solver/)** · no install, no server

![nano-solver solving a 3-bet pot on a flush-completing river](assets/app.png)

Pick a preset or type your own spot: board, both ranges in normal notation (`TT+, A2s+, KQo, AhQh:0.5`), pot, stack, and bet sizes. Hit solve. Click any action to walk down the tree the way you would in PioSolver. Hover a hand class to see each combo's EV per action, its equity, and what regret matching will make it do next.

## Why poker can't be solved like chess

A chess engine searches a tree where both players see the whole board. Every position has a value, so you can search, prune, and back the values up.

Poker breaks that. You don't know your opponent's cards, so "the position" isn't a single node. It's a probability distribution over every hand they could hold, and the right play for your hand depends on how you play *all your other hands* in the same spot. Bluff too often and they call everything. Never bluff and they fold everything you bet. There is no "best move" for one hand in isolation, only a best **strategy** for the whole range.

So instead of searching, a solver *learns*. It plays the spot against itself, over and over, nudging each hand toward the actions it regrets not taking.

## How it solves

1. **Build the tree.** Every legal sequence of checks, bets, raises, calls and folds for the sizes you gave it.
2. **Start uniform.** Every hand plays every action with equal probability.
3. **Traverse range vs range.** One pass computes, for *every* combo at once, the EV of each action against the opponent's current range, with card removal exact (your A♥ makes their flushes less likely).
4. **Accumulate regret.** `regret[a] += EV(a) − EV(what I actually did)`.
5. **Regret matching.** Next iteration, play each action in proportion to its positive regret.
6. **Average.** The *average* strategy over all iterations converges to a Nash equilibrium. To measure how close it is, compute a best response for each player. **Exploitability** is how much that perfect counter-strategy wins, in % of the pot.

## Why the game tree explodes

**[▶ see it branch](https://suryaj13.github.io/nano-solver/tree.html)**

![the flop tree, heads-up](assets/tree.png)

The second page draws the real public game tree, ring by ring. One decision opens 3 or 4 options, each street deals up to 48 new cards, and a third player multiplies everything. The counter uses the same sizing rules as the solver's tree builder (a test checks they agree node for node). Bets are 33% and 75% of the pot on every street, raises are 60%, two raises are allowed per street, and stacks are 100bb:

| decision nodes | river | turn | flop | preflop |
|---|---:|---:|---:|---:|
| heads-up | 24 | 12,120 | 3.38 million | 369 billion |
| 3-way | 294 | 286,000 | 85.8 million | 9.08 trillion |

A solver needs a strategy at every node **for every hand it could hold there** (1,326 preflop, 1,081 on the river). So heads-up from the flop is 3.65 billion info sets, and 3-way preflop is 9.8 quadrillion. Adding one more bet size multiplies the flop tree by 3 to 4. That's with only two sizes. Real no-limit lets you bet any amount.

On a heads-up river, **solve this river tree** runs the real CFR on exactly the tree you drew, then redraws every line by how often equilibrium play actually reaches it. Most of the tree barely gets played: on the default tree, 21 of the 45 endings carry 99% of the action.

## Correctness: it gets the textbook answer

The "Toy game" preset is the classic polarized river: OOP holds either the nuts or air, IP holds a bluff-catcher, and the bet is pot-sized. Game theory says OOP should bluff exactly 1 combo for every 2 value combos (bluffs are 1/3 of bets, which gives the caller 2:1 odds, exactly break-even), and IP should call 50% (which makes the bluffs break even). The solver lands on exactly that. A test asserts it: value bets > 98%, bluff share 1/3 ± 0.02, call frequency 50% ± 3%, exploitability < 0.1% of pot.

The other tests check the 7-card evaluator against brute force, range notation, and the fast terminal evaluator against a naive reference.

```
npm test      # node --test, no dependencies
npm run bench # writes bench/results.json
```

## Making it fast

Reference spot: BTN vs BB single-raised pot, river K♠9♥6♦3♣2♠, 469 vs 346 combos, 28 decision nodes, two bet sizes per player plus raises.

**1. Terminal evaluation: O(n²) → O(n).** At showdown, every one of my hands needs "opponent reach I beat minus opponent reach that beats me", excluding the opponent's hands that share a card with mine. Naively, that's every pair. Instead, sort both ranges by hand strength once, sweep up and down with running sums, and fix up card removal with per-card running totals (inclusion–exclusion: subtract hands holding either of my cards, add back the one combo holding both).

![terminal speedup](assets/terminals.png)

**2. Better algorithms.** Vanilla CFR averages every iteration equally, so the terrible early strategies linger. CFR+ floors regrets at zero and weights later iterations more. Discounted CFR (α = 1.5, β = 0, γ = 2) shrinks old positive and negative regrets at different rates and weights the average quadratically.

![convergence](assets/convergence.png)

| algorithm | iterations to 0.3% pot | time |
|---|---:|---:|
| vanilla CFR | 1,320 | 2.87 s |
| CFR+ | 280 | 0.65 s |
| **Discounted CFR** | **150** | **0.34 s** |

Together: vanilla CFR with naive terminals would need about 1,320 × 93 ms ≈ 2 minutes for this spot. Now it takes 0.34 s, over 300x faster. Numbers are from `npm run bench` on Node 22, single thread.

**3. Everything is vectorized over hands.** Regrets and strategies live in one flat `Float64Array` per node (`hands × actions`), so an iteration is a few tight loops per node, not millions of per-hand recursive calls. The UI solves in a Web Worker, so the page never stutters.

## What it doesn't do (yet)

River only: no turn or flop card dealing, which is where real solvers spend their memory (the tree multiplies by ~45 per street). Heads-up only. No bucketing or abstraction, since the river doesn't need it. These are the next steps.

## Layout

```
docs/core/cards.js    card encoding, 7-card evaluator, 13x13 grid labels
docs/core/range.js    range notation parser
docs/core/tree.js     betting tree builder (sizes, raise caps, all-in collapse)
docs/core/solver.js   range-vs-range CFR / CFR+ / DCFR, best response, inspector
docs/worker.js        runs the solver off the main thread
docs/app.js           the visualizer
docs/tree.html        game-tree explosion page (treeviz.js)
docs/core/treesize.js public-tree counter: 2-3 players, any street, chance nodes
bench/                benchmark and figures
tests/                node --test suite
```
