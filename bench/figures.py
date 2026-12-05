# Renders README figures from bench/results.json.  python3 bench/figures.py
import json, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
r = json.load(open("bench/results.json"))
BG, FG, MUTED, GRID = "#0a0d12", "#e8eef5", "#8a96a6", "#1e252f"
COL = {"cfr": "#4c8dff", "cfr+": "#f2a33a", "dcfr": "#7ee2b8"}
NAME = {"cfr": "vanilla CFR", "cfr+": "CFR+", "dcfr": "Discounted CFR"}
plt.rcParams.update({"font.family": "DejaVu Sans", "text.color": FG, "axes.labelcolor": MUTED, "xtick.color": MUTED, "ytick.color": MUTED})

fig, ax = plt.subplots(figsize=(9, 4.6), dpi=160, facecolor=BG); ax.set_facecolor(BG)
for k, pts in r["convergence"].items():
    x, y = zip(*pts); ax.plot(x, y, color=COL[k], lw=2.4, label=f'{NAME[k]}  ({r["timeToTarget"][k]["iterations"]} it · {r["timeToTarget"][k]["ms"]/1000:.2f}s to 0.3%)')
ax.axhline(0.3, color="#7ee2b8", ls="--", lw=1, alpha=.5); ax.text(1.05, 0.34, "0.3% of pot", color="#7ee2b8", alpha=.8, fontsize=9)
ax.set_xscale("log"); ax.set_yscale("log"); ax.grid(color=GRID, lw=.8); [s.set_visible(False) for s in ax.spines.values()]
ax.set_xlabel("iterations"); ax.set_ylabel("exploitability (% of pot)")
ax.set_title("same spot, three algorithms: how fast each reaches equilibrium", color=FG, fontsize=12, loc="left", pad=12)
ax.legend(frameon=False, labelcolor=FG, fontsize=9.5)
fig.tight_layout(); fig.savefig("assets/convergence.png", facecolor=BG)

fig, ax = plt.subplots(figsize=(9, 2.6), dpi=160, facecolor=BG); ax.set_facecolor(BG)
t = r["terminals"]; vals = [t["naive_ms_per_iter"], t["sweep_ms_per_iter"]]
bars = ax.barh(["naive O(n²) showdown", "sorted sweep O(n)"], vals, color=["#4c8dff", "#7ee2b8"], height=.55)
for b, v in zip(bars, vals): ax.text(v + 1.2, b.get_y() + b.get_height()/2, f"{v:.1f} ms / iteration", va="center", color=FG, fontsize=10)
ax.invert_yaxis(); ax.set_xlim(0, max(vals) * 1.3); ax.set_xticks([]); [s.set_visible(False) for s in ax.spines.values()]
ax.tick_params(axis="y", colors=FG, labelsize=10.5, length=0)
ax.set_title(f"terminal evaluation, {r['hands'][0]} vs {r['hands'][1]} combos: {t['speedup']:.0f}x faster, identical results", color=FG, fontsize=12, loc="left")
fig.tight_layout(); fig.savefig("assets/terminals.png", facecolor=BG)
print("ok")
