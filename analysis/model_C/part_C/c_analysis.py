"""Part C follow-up analysis (run after c_cluster.py).

1. Does the best hint differ by player cluster?
   a) observed:  mean y_label by cluster x arm, arm-minus-none with player bootstrap CI
   b) model:     counterfactual predictions (same decision point, each arm in turn),
                 predicted uplift of each arm over `none` within each cluster
2. Paired comparison of models on the same decision points, with a player-level
   bootstrap CI for the MAE / MSE difference.

Bootstrap resamples PLAYERS (not decision points), because rows of one player are not
independent. Cluster for each row = the cluster the player got when it was in the test fold.

3. Overall effect of each arm vs none (all players) for y_label under three label weights
   and for next-move optimality.

Outputs (out/): C_arm_by_cluster.csv, C_uplift_model.csv, C_paired_test.csv,
                C_arm_overall.csv, C_analysis.txt
"""
from pathlib import Path

import numpy as np
import pandas as pd

OUT = Path(__file__).parent / "out"
B = 5000
rng = np.random.default_rng(42)
NAMES = {"0": "0 卡關型", "1": "1 一般型", "2": "2 高手型"}


def boot_ci(df, stat, B=B):
    """Percentile CI of stat(df) resampling players with replacement."""
    groups = {p: g for p, g in df.groupby("player_id")}
    ids = np.array(list(groups))
    vals = []
    for _ in range(B):
        samp = pd.concat([groups[p] for p in rng.choice(ids, len(ids))])
        v = stat(samp)
        if np.isfinite(v):
            vals.append(v)
    vals = np.array(vals)
    return np.percentile(vals, 2.5), np.percentile(vals, 97.5), vals


def overall_arm_effects(dp, B=B):
    """Arm-minus-none difference in mean outcome, bootstrapping players (vectorised).

    Outcomes: y_label with repeat/reversal weight w in {0, 0.5, 1} (w=0.5 is the official
    label) and next_move_optimal (was the first move after the decision point optimal?).
    """
    rng3 = np.random.default_rng(42)
    d = dp.copy()
    outcomes = {f"y_label_w{w}": d.y_progress - w * (d.fut_repeats + d.fut_reversals) for w in (0, 0.5, 1)}
    outcomes["next_move_optimal"] = d.fut_next_move_optimal.astype(float)
    players = d.player_id.unique()
    idx = rng3.integers(0, len(players), size=(B, len(players)))
    rows = []
    for name, y in outcomes.items():
        d["_y"] = y
        s = d.pivot_table(index="player_id", columns="arm", values="_y", aggfunc="sum", fill_value=0).reindex(players)
        n = d.pivot_table(index="player_id", columns="arm", values="_y", aggfunc="count", fill_value=0).reindex(players)
        for a in [x for x in s.columns if x != "none"]:
            est = s[a].sum() / n[a].sum() - s["none"].sum() / n["none"].sum()
            bs = s[a].values[idx].sum(1) / n[a].values[idx].sum(1) - \
                 s["none"].values[idx].sum(1) / n["none"].values[idx].sum(1)
            rows.append(dict(outcome=name, arm=a, n_arm=int(n[a].sum()), n_none=int(n["none"].sum()),
                             mean_arm=s[a].sum() / n[a].sum(), mean_none=s["none"].sum() / n["none"].sum(),
                             diff_vs_none=est, ci_low=np.percentile(bs, 2.5), ci_high=np.percentile(bs, 97.5)))
    return pd.DataFrame(rows)


def main():
    dp = pd.read_csv(OUT / "dp_features_clean.csv")
    clus = pd.read_csv(OUT / "C_clusters.csv", dtype={"cluster": str})
    cf = pd.read_csv(OUT / "C_counterfactual.csv", dtype={"cluster": str})
    pred = pd.read_csv(OUT / "C_predictions.csv")
    arms = sorted(dp.arm.unique())
    others = [a for a in arms if a != "none"]
    lines = []

    # ---------------- 1a. observed outcome by cluster x arm ----------------
    test_cl = clus[~clus.in_train].groupby("player_id").cluster.agg(lambda s: s.mode()[0])
    dp["cluster"] = dp.player_id.map(test_cl)
    rows = []
    for c, g in dp.groupby("cluster"):
        for a in others:
            def eff(s, a=a):
                return s.loc[s.arm == a, "y_label"].mean() - s.loc[s.arm == "none", "y_label"].mean()
            lo, hi, _ = boot_ci(g, eff)
            rows.append(dict(cluster=c, n_players=g.player_id.nunique(), arm=a,
                             n_arm=(g.arm == a).sum(), n_none=(g.arm == "none").sum(),
                             mean_arm=g.loc[g.arm == a, "y_label"].mean(),
                             mean_none=g.loc[g.arm == "none", "y_label"].mean(),
                             diff_vs_none=eff(g), ci_low=lo, ci_high=hi))
    obs = pd.DataFrame(rows)
    obs.to_csv(OUT / "C_arm_by_cluster.csv", index=False)
    lines.append("=== 1a. Observed y_label: arm minus none, within cluster (95% player-bootstrap CI) ===")
    lines.append(obs.round(3).to_string(index=False))

    # ---------------- 1b. model counterfactual uplift ----------------
    rows = []
    for model, g in cf.groupby("model"):
        for c, gc in g.groupby("cluster"):
            for a in others:
                def upl(s, a=a):
                    return (s[f"pred_{a}"] - s["pred_none"]).mean()
                lo, hi, _ = boot_ci(gc, upl, B=2000)
                rows.append(dict(model=model, cluster=c, n_players=gc.player_id.nunique(),
                                 n_rows=len(gc), arm=a, uplift_vs_none=upl(gc),
                                 ci_low=lo, ci_high=hi))
            means = {a: gc[f"pred_{a}"].mean() for a in arms}
            rows[-1]["best_arm"] = max(means, key=means.get)
    upl = pd.DataFrame(rows)
    upl["best_arm"] = upl.groupby(["model", "cluster"]).best_arm.transform("last")
    upl.to_csv(OUT / "C_uplift_model.csv", index=False)
    lines.append("\n=== 1b. Model counterfactual: predicted y_label(arm) - y_label(none), test rows only ===")
    lines.append("(rows pooled over 3 repeats; CI = 95% player bootstrap)")
    lines.append(upl.round(3).to_string(index=False))

    # ---------------- 2. paired comparison ----------------
    pred["ae"] = (pred.y_true - pred.y_pred).abs()
    pred["se"] = (pred.y_true - pred.y_pred) ** 2
    pred = pred.merge(dp[["dp_id", "player_id"]], on="dp_id")
    # average each decision point's error over the 3 repeats
    per_dp = pred.groupby(["model", "dp_id", "player_id"])[["ae", "se"]].mean().reset_index()
    wide = per_dp.pivot_table(index=["dp_id", "player_id"], columns="model", values=["ae", "se"]).reset_index()
    wide.columns = ["_".join(c).strip("_") for c in wide.columns]

    rows = []
    for m in ["rf_C_cluster", "rf_C_interact", "dummy_mean"]:
        for met in ["ae", "se"]:
            wide["d"] = wide[f"{met}_{m}"] - wide[f"{met}_rf_baseline"]
            lo, hi, vals = boot_ci(wide[["player_id", "d"]], lambda s: s.d.mean())
            n_pl = wide.groupby("player_id").d.mean()
            rows.append(dict(model=m, vs="rf_baseline", metric="MAE" if met == "ae" else "MSE",
                             diff=wide.d.mean(), ci_low=lo, ci_high=hi,
                             p_boot_two_sided=min(1.0, 2 * min((vals >= 0).mean(), (vals <= 0).mean())),
                             players_better=(n_pl < 0).sum(), n_players=len(n_pl)))
    paired = pd.DataFrame(rows)
    paired.to_csv(OUT / "C_paired_test.csv", index=False)
    lines.append("\n=== 2. Paired comparison vs rf_baseline (negative diff = better than baseline) ===")
    lines.append("(per decision point error averaged over 3 repeats; 95% CI and p from player bootstrap)")
    lines.append(paired.round(4).to_string(index=False))

    # ---------------- 3. overall arm effects (all players), two outcomes + label sensitivity ----
    lines.append("\n=== 3. Overall effect of each arm vs none, all players (95% player-bootstrap CI) ===")
    arm_overall = overall_arm_effects(dp)
    arm_overall.to_csv(OUT / "C_arm_overall.csv", index=False)
    lines.append(arm_overall.round(3).to_string(index=False))

    text = "\n".join(lines)
    (OUT / "C_analysis.txt").write_text(text, encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
