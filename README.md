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
bench/                benchmark and figures
tests/                node --test suite
```
