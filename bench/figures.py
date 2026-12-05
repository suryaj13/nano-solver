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

# banner in the same style as the other repos (profile README)
def banner(out, size):
    MUT, GR = "#8b949e", "#30363d"
    fig = plt.figure(figsize=size, facecolor="#0d1117")
    fig.text(0.05, 0.72, "nano-solver", fontsize=50, fontweight="bold", color="#e6edf3")
    fig.text(0.05, 0.56, "watch a computer solve poker", fontsize=21, color=MUT)
    fig.text(0.05, 0.40, "CFR · CFR+ · discounted CFR · range vs range · card removal", fontsize=13.5, color="#58a6ff", family="DejaVu Sans Mono")
    d = r["timeToTarget"]["dcfr"]
    fig.text(0.05, 0.13, f"{d['ms']/1000:.2f}s", fontsize=46, fontweight="bold", color="#3fb950")
    fig.text(0.235, 0.155, f"to Nash within 0.3% of pot, {r['hands'][0]} vs {r['hands'][1]} combos", fontsize=15, color="#e6edf3")
    ax = fig.add_axes([0.66, 0.24, 0.30, 0.56]); ax.set_facecolor("#0d1117")
    for k, pts in r["convergence"].items():
        x, y = zip(*pts); ax.plot(x, y, color=COL[k], lw=2.2, label=NAME[k])
    ax.set_xscale("log"); ax.set_yscale("log"); ax.tick_params(labelsize=9, colors=MUT)
    for s in ax.spines.values(): s.set_color(GR)
    ax.spines["top"].set_visible(False); ax.spines["right"].set_visible(False)
    ax.legend(frameon=False, labelcolor="#e6edf3", fontsize=9)
    fig.text(0.66, 0.07, "exploitability (% pot) vs iterations", fontsize=11, color=MUT)
    fig.text(0.05, 0.03, "github.com/suryaj13/nano-solver", fontsize=11, color=MUT, family="DejaVu Sans Mono")
    fig.savefig(out, dpi=100, facecolor="#0d1117"); plt.close(fig)
banner("assets/banner.png", (12.8, 4.0))
