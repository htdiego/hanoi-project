"""Reproduces the cross-model results and figures of the final report.

Run from the project root (needs analysis/common.py and analysis/out/*.csv):
    python report_analysis.py
Writes CSV tables to analysis/out/report/ and figures to figures/.

Differences from the earlier unified.py, which this script replaces:
  * hints with equal predicted scores share the choice equally, so results do not
    depend on floating-point noise between runs;
  * Model C uses the same clustering as c_cluster.py (fitted on all training-fold
    players, clusters numbered by their mean optimal-move rate).
"""
import logging
import sys
import warnings
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

warnings.filterwarnings("ignore")
logging.getLogger("matplotlib.font_manager").setLevel(logging.ERROR)
sys.path.insert(0, "analysis")
from common import *  # noqa: E402,F403  (load, make_model, feature lists, metrics)
from scipy.stats import chisquare  # noqa: E402
from sklearn.model_selection import KFold  # noqa: E402

OUT, FIG = Path("analysis/out/report"), Path("figures")
OUT.mkdir(parents=True, exist_ok=True)
FIG.mkdir(exist_ok=True)
ARMS = ["none", "review", "subgoal", "planning"]
NAMES = {"none": "No hint", "review": "Review", "subgoal": "Subgoal", "planning": "Planning"}
REPS = ["fold_r0", "fold_r1", "fold_r2"]
N_BOOT, SEED = 2000, 42

d = load()
players = pd.read_csv("analysis/out/players.csv")
games = pd.read_csv("analysis/out/games.csv")
all_dp = pd.read_csv("analysis/out/dp_features_all.csv")
folds = pd.read_csv("analysis/out/folds.csv").set_index("player_id")
auto = d[~d.requested].reset_index(drop=True)          # randomized, automatic hints


def clusters(rep, fold, k=3):
    """Cluster label of every player; everything is fitted on training-fold players."""
    X = players.set_index("player_id")[PCOLS]
    tr = X.loc[folds.index[folds[rep] != fold]]
    imp = SimpleImputer(strategy="median").fit(tr)
    sc = StandardScaler().fit(imp.transform(tr))
    km = KMeans(k, n_init=10, random_state=SEED).fit(sc.transform(imp.transform(tr)))
    rank = np.argsort(np.argsort(km.cluster_centers_[:, 0]))      # 0 = lowest optimal rate
    return pd.Series(rank[km.predict(sc.transform(imp.transform(X)))], index=X.index).astype(str)


SPEC = {"A": (BASE_NUM, ["arm"]), "B": (BASE_NUM + SKILL_NUM, ["arm"]), "C": (BASE_NUM, ["arm", "cluster"])}


def splits(data):
    for r in REPS:
        for k in range(5):
            x = data.assign(cluster=data.player_id.map(clusters(r, k)))
            yield r, k, x[x[r] != k], x[x[r] == k]


# ---------------------------------------------------------------- prediction (Table IV)
def prediction():
    rows = []
    for r, k, tr, te in splits(d):
        y = te[TARGET]
        preds = {"Mean baseline": np.full(len(te), tr[TARGET].mean())}
        for n, (num, cat) in SPEC.items():
            X = num + cat
            preds[n] = make_model(num, cat).fit(tr[X], tr[TARGET]).predict(te[X])
        for n, p in preds.items():
            rows.append((n, mean_absolute_error(y, p), mean_squared_error(y, p) ** .5, r2_score(y, p)))
    t = pd.DataFrame(rows, columns=["model", "MAE", "RMSE", "R2"]).groupby("model").agg(["mean", "std"])
    t.round(4).to_csv(OUT / "prediction.csv")
    print(t.round(3))


# ------------------------------------------------- off-policy evaluation (Table VII, Fig. 5)
def policy_evaluation():
    parts = []
    for r, k, tr, te in splits(auto):
        o = te[["dp_id", "player_id", "arm", "arm_prob"]].assign(y=te[TARGET])
        for n, (num, cat) in SPEC.items():
            X = num + cat
            m = make_model(num, cat).fit(tr[X], tr[TARGET])
            for a in ARMS:
                o[f"{n}_{a}"] = m.predict(te[X].assign(arm=a))
        parts.append(o)
    o = pd.concat(parts, ignore_index=True)
    n, idx = len(o), np.arange(len(o))
    taken = o.arm.map(ARMS.index).values
    mu = {m: o[[f"{m}_{a}" for a in ARMS]].values for m in SPEC}
    pol = {"Random": np.full((n, 4), .25)}
    for i, a in enumerate(ARMS):
        pol[f"Always {NAMES[a].lower()}"] = np.eye(4)[np.full(n, i)]
    for m in SPEC:
        best = np.round(mu[m], 8) == np.round(mu[m], 8).max(1, keepdims=True)
        pol[f"Model {m}"] = best / best.sum(1, keepdims=True)       # ties share equally
        print(m, "choice shares", dict(zip(ARMS, pol[f"Model {m}"].mean(0).round(3).tolist())),
              "ties", round((best.sum(1) > 1).mean(), 3),
              "median max-min", round(np.median(np.ptp(mu[m], axis=1)), 3))
    res = {}
    for om in SPEC:
        s = pd.DataFrame({p: (q * mu[om]).sum(1) + q[idx, taken] / o.arm_prob * (o.y - mu[om][idx, taken])
                          for p, q in pol.items()})
        s["dp_id"], s["player_id"] = o.dp_id, o.player_id
        s = s.groupby(["dp_id", "player_id"], as_index=False).mean()          # average the 3 repeats
        g = s.groupby("player_id")[list(pol)]
        S, N = g.sum().values, g.size().values
        b = np.random.default_rng(SEED).integers(0, len(N), (N_BOOT, len(N)))
        boot = pd.DataFrame(S[b].sum(1) / N[b].sum(1)[:, None], columns=list(pol))
        val, diff = s[list(pol)].mean(), boot.sub(boot["Random"], axis=0)
        t = pd.DataFrame({"value": val, "diff": val - val["Random"],
                          "lo": diff.quantile(.025), "hi": diff.quantile(.975)})
        t.round(4).to_csv(OUT / f"policy_outcome_{om}.csv")
        res[om] = t
        print("\noutcome model", om, "n =", len(s), "\n", t.round(3))
        if om == "A":
            for m in "BC":
                x = boot[f"Model {m}"] - boot["Model A"]
                print(f"Model {m} - Model A", round(val[f"Model {m}"] - val["Model A"], 3),
                      x.quantile([.025, .975]).round(3).tolist())
    return res


# ----------------------------------------------- observed hint effects (Tables IX, X)
def effects(x, col, n_boot=5000):
    g = x.groupby(["player_id", "arm"])[col].agg(["sum", "count"]).unstack(fill_value=0)
    S = g["sum"].reindex(columns=ARMS, fill_value=0).values
    N = g["count"].reindex(columns=ARMS, fill_value=0).values
    b = np.random.default_rng(SEED).integers(0, len(S), (n_boot, len(S)))
    with np.errstate(all="ignore"):
        B = S[b].sum(1) / N[b].sum(1)
    m = S.sum(0) / N.sum(0)
    rows = []
    for i, a in enumerate(ARMS):
        q = np.nanpercentile(B[:, i], [2.5, 97.5])
        e = np.nanpercentile(B[:, i] - B[:, 0], [2.5, 97.5])
        w = np.nanpercentile(B[:, i] - B[:, 0], [5 / 24, 100 - 5 / 24])       # Bonferroni, 12 comparisons
        rows.append(dict(arm=a, n=int(N[:, i].sum()), mean=m[i], lo=q[0], hi=q[1], effect=m[i] - m[0],
                         e_lo=e[0], e_hi=e[1], bonf_lo=w[0], bonf_hi=w[1]))
    return pd.DataFrame(rows)


def hint_effects():
    x = auto.assign(next_optimal=auto.fut_next_move_optimal.astype(float), w0=auto.y_progress,
                    w1=auto.y_progress - auto.fut_repeats - auto.fut_reversals)
    t = pd.concat([effects(x, c).assign(outcome=c) for c in ["next_optimal", TARGET, "w0", "w1"]])
    t.round(4).to_csv(OUT / "hint_effects.csv", index=False)
    print("\n", t.round(3).to_string())
    test = pd.DataFrame({r: {p: clusters(r, folds.loc[p, r])[p] for p in folds.index} for r in REPS})
    x["type"] = x.player_id.map(test.mode(axis=1)[0]).map({"0": "Struggling", "1": "Typical", "2": "Expert"})
    t = pd.concat([effects(g, TARGET).assign(type=n, players=g.player_id.nunique()) for n, g in x.groupby("type")])
    t.round(4).to_csv(OUT / "hint_effects_by_type.csv", index=False)
    print("\n", t.round(2).to_string())


# ------------------------------------------------------------------- diagnostics (Sec. VII)
def diagnostics():
    y, fit = auto[TARGET], auto.groupby("arm")[TARGET].transform("mean")
    seen = auto[auto.hint_shown & auto.exposure_ms.notna()].exposure_ms
    again = all_dp[all_dp.dp_rank_in_position > 0].groupby(["game_id", "n_legal_before"]).hint_shown.max()
    none = auto[auto.arm == "none"].join(again.rename("later"), on=["game_id", "n_legal_before"])
    pos = {g: t.n_legal_before.values for g, t in all_dp.groupby("game_id")}
    overlap = np.mean([((pos[g] > n) & (pos[g] < n + 5)).any() for g, n in zip(auto.game_id, auto.n_legal_before)])
    c0, c1 = all_dp[~all_dp.requested].arm.value_counts(), auto.arm.value_counts()
    n, z = auto.groupby("arm").size(), 1.959964 + .841621
    lines = [
        f"variance explained by hint type: {((fit - y.mean())**2).sum() / ((y - y.mean())**2).sum():.4f}",
        f"games not solved: {(games.outcome != 'solved').sum()} / {len(games)}",
        f"last-5 optimal rate > 0.4: {(auto.last5_optimal_rate > .4).mean():.3f}",
        f"hints visible < 1 s: {(seen < 1000).sum()} / {len(seen)}",
        f"no-hint samples that saw a hint before the next move: {int((none.later == True).sum())} / {len(none)}",
        f"windows containing a later decision point: {overlap:.3f}",
        f"raw automatic draws: {c0.to_dict()}  retained: {(c1 / c0).round(3).to_dict()}",
        f"equal allocation test: raw p = {chisquare(c0).pvalue:.3f}, after cleaning p = {chisquare(c1).pvalue:.3f}",
        f"five most active players: {auto.player_id.value_counts().head(5).sum() / len(auto):.3f} of samples",
        "minimum detectable difference from no hint (80% power, 5% level, samples independent): "
        + str({a: round(float(z * y.std() * (1 / n[a] + 1 / n["none"]) ** .5), 2) for a in ARMS[1:]}),
        f"samples per hint needed to detect 0.2: {2 * (z * y.std() / .2) ** 2:.0f}; 0.5: {2 * (z * y.std() / .5) ** 2:.0f}",
    ]
    (OUT / "diagnostics.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n" + "\n".join(lines))


# -------------------------------------------------- sensitivity of Model A (Sec. VI-A)
def sensitivity():
    X = BASE_NUM + ["arm"]
    grouped = [(np.where(d[r] != k)[0], np.where(d[r] == k)[0]) for r in REPS for k in range(5)]
    by_row = [s for seed in range(3) for s in KFold(5, shuffle=True, random_state=seed).split(d)]
    runs = [({}, "grouped by player", grouped), ({}, "random rows (leaky)", by_row)]
    for kw in [dict(n_estimators=100), dict(n_estimators=600), dict(max_depth=4), dict(max_depth=None),
               dict(min_samples_leaf=2), dict(min_samples_leaf=10), dict(min_samples_leaf=20),
               dict(max_features=.3), dict(max_features=1.0)]:
        runs.append((kw, "grouped by player", grouped))
    rows = []
    for kw, name, sp in runs:
        s = []
        for tr, te in sp:
            m = make_model(BASE_NUM).set_params(**{f"rf__{a}": v for a, v in kw.items()})
            p = m.fit(d.iloc[tr][X], d.iloc[tr][TARGET]).predict(d.iloc[te][X])
            s.append((mean_absolute_error(d.iloc[te][TARGET], p), r2_score(d.iloc[te][TARGET], p)))
        rows.append((name, str(kw or "default"), *np.mean(s, 0).round(3)))
    t = pd.DataFrame(rows, columns=["split", "change", "MAE", "R2"])
    t.to_csv(OUT / "sensitivity.csv", index=False)
    print("\n", t.to_string())


# ----------------------------------------------------------------------------- figures
INK, MUTED, GRID, BLUE, AQUA, GOLD = "#1a1a19", "#5f5e5a", "#dddcd6", "#2a78d6", "#178a68", "#b87500"
plt.rcParams.update({"font.family": ["Arial", "Liberation Sans", "DejaVu Sans"], "font.size": 8, "axes.edgecolor": MUTED,
                     "axes.labelcolor": INK, "xtick.color": MUTED, "ytick.color": INK, "axes.linewidth": .6,
                     "axes.spines.top": False, "axes.spines.right": False, "xtick.major.width": .6,
                     "ytick.major.size": 0, "savefig.dpi": 400, "axes.axisbelow": True})


def fig_label():
    v = np.floor(d[TARGET] + .5).astype(int)              # integer bins, halves rounded up
    c = v.value_counts().reindex(range(-8, 6), fill_value=0)
    f, ax = plt.subplots(figsize=(3.4, 1.95))
    ax.bar(c.index, c.values, width=.82, color=[BLUE if i > 0 else "#9dbfe8" for i in c.index])
    ax.axvline(d[TARGET].mean(), color=INK, lw=.9, ls=(0, (3, 2)))
    ax.text(d[TARGET].mean() + .15, c.max() * 1.02, f"mean {d[TARGET].mean():.2f}", fontsize=7.5, color=INK, ha="left")
    ax.set(xlabel="Label (progress score, rounded)", ylabel="Decision points", xticks=range(-8, 6, 2))
    ax.tick_params(axis="y", colors=MUTED); ax.yaxis.grid(True, color=GRID, lw=.5)
    f.tight_layout(pad=.4); f.savefig(FIG / "fig3_label.png"); plt.close(f)


def fig_importance():
    imp = {"Hint type": -.007, "Time": .030, "Cumulative behavior": .050, "Board and progress": .156,
           "Last five moves": .212}                       # output of run_A.py (A_importance.csv)
    f, ax = plt.subplots(figsize=(3.4, 1.65))
    ax.barh(list(imp), list(imp.values()), height=.6, color=[GOLD] + [BLUE] * 4)
    for i, v in enumerate(imp.values()):
        ax.text(max(v, 0) + .004, i, f"{v:.3f}".replace("-", "\u2212"), va="center", fontsize=7.5, color=INK)
    ax.axvline(0, color=MUTED, lw=.6); ax.set(xlabel="Increase in MAE after permutation", xlim=(-.012, .245))
    ax.spines["left"].set_visible(False)
    f.tight_layout(pad=.4); f.savefig(FIG / "fig4_importance.png"); plt.close(f)


def fig_policy(res):
    order = ["Always subgoal", "Always review", "Always no hint", "Always planning", "Model A", "Model B", "Model C"]
    f, ax = plt.subplots(figsize=(3.4, 2.85))
    ypos = np.array([0, 1, 2, 3, 4.6, 5.6, 6.6])
    for j, (om, col, mk) in enumerate([("A", BLUE, "o"), ("B", AQUA, "s"), ("C", GOLD, "^")]):
        t = res[om].loc[order]; y = ypos + (j - 1) * .24
        ax.hlines(y, t.lo, t.hi, color=col, lw=1.2)
        ax.plot(t["diff"], y, mk, color=col, ms=4, mec="white", mew=.5, label=f"{om}")
    ax.axvline(0, color=INK, lw=.8)
    ax.set_yticks(ypos, order); ax.invert_yaxis(); ax.xaxis.grid(True, color=GRID, lw=.5)
    ax.set_xlabel("Estimated difference from random hints"); ax.spines["left"].set_visible(False)
    f.legend(*ax.get_legend_handles_labels(), title="Outcome model", ncol=3, loc="upper center", frameon=False,
             fontsize=7.5, title_fontsize=7.5, handletextpad=.2, columnspacing=1.4, bbox_to_anchor=(.58, 1.01))
    f.tight_layout(pad=.4, rect=(0, 0, 1, .89)); f.savefig(FIG / "fig5_policy.png"); plt.close(f)


if __name__ == "__main__":
    prediction()
    result = policy_evaluation()
    hint_effects()
    diagnostics()
    sensitivity()
    fig_label(); fig_importance(); fig_policy(result)
