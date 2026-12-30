"""Part C: Baseline features + player cluster (K-Means on players.csv) -> RandomForest.

Leakage rules followed:
- Folds come from out/folds.csv (grouped by player_id, 3 repeats x 5 folds = 15 folds).
- K-Means imputer / scaler / KMeans are fit ONLY on training-fold players, test players
  are assigned to the nearest centroid.
- RF imputation (median + indicator) and one-hot encoding live inside a Pipeline, so they
  are fit on the training fold only.

Outputs (in out/):
  C_results.csv      model, repeat, fold, n_test, MAE, RMSE, R2
  C_predictions.csv  model, repeat, fold, dp_id, y_true, y_pred
  C_clusters.csv     per fold: player -> cluster, whether the player was in training
  C_summary.txt      mean/std over the 15 folds + cluster profiles
"""
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score, silhouette_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

SEED = 42
OUT = Path(__file__).parent / "out"
TARGET = "y_label"

# ---- Baseline features: replace with the team's agreed list if it differs ----
# Only information available at decision time. Excluded: ids, timestamps, raw `state`
# string, randomisation internals (arm_prob, rng_draw), post-hint info (hint_shown,
# text_id, exposure_ms, dismissed_by), anything from the future (fut_*, y_*,
# game_outcome, dp_rank_in_position, is_review_empty, game_has_seq_gap).
BASE_NUM = [
    "n_disks", "dist_frac", "move_frac", "moves_since_progress", "pause_ms",
    "since_last_move_ms", "illegal_rate_so_far", "reverse_rate_so_far", "revisit_rate_so_far",
    "last5_reverse_cnt", "last5_revisit_cnt", "last5_mean_pause_ms", "last5_progress",
    "last5_illegal_cnt",
]
BASE_CAT = ["arm"]

CLUSTER_FEATS = ["optimal_rate", "reverse_rate", "revisit_rate", "illegal_rate",
                 "median_pause_ms", "excess_ratio_solved"]
N_CLUSTERS = 3


def make_rf(num_cols, cat_cols):
    pre = ColumnTransformer([
        ("num", SimpleImputer(strategy="median", add_indicator=True), num_cols),
        ("cat", OneHotEncoder(handle_unknown="ignore"), cat_cols),
    ])
    rf = RandomForestRegressor(n_estimators=300, max_depth=8, min_samples_leaf=5,
                               max_features=0.5, random_state=SEED, n_jobs=-1)
    return Pipeline([("pre", pre), ("rf", rf)])


def fit_clusters(players, train_ids, test_ids):
    """Fit imputer + scaler + KMeans on training players only; assign everyone."""
    tr = players.loc[players.player_id.isin(train_ids)]
    imp = SimpleImputer(strategy="median").fit(tr[CLUSTER_FEATS])
    sc = StandardScaler().fit(imp.transform(tr[CLUSTER_FEATS]))
    Xtr = sc.transform(imp.transform(tr[CLUSTER_FEATS]))
    km = KMeans(n_clusters=N_CLUSTERS, n_init=10, random_state=SEED).fit(Xtr)
    sil = silhouette_score(Xtr, km.labels_)

    sub = players.loc[players.player_id.isin(set(train_ids) | set(test_ids))]
    lab = km.predict(sc.transform(imp.transform(sub[CLUSTER_FEATS])))
    # name clusters by mean optimal_rate (0 = lowest) so labels are comparable across folds
    order = np.argsort(sc.inverse_transform(km.cluster_centers_)[:, 0])
    rename = {old: new for new, old in enumerate(order)}
    lab = np.array([rename[l] for l in lab])
    return pd.Series(lab, index=sub.player_id.values).astype(str), sil


def metrics(y, p):
    return dict(MAE=mean_absolute_error(y, p), RMSE=float(np.sqrt(mean_squared_error(y, p))),
                R2=r2_score(y, p))


def main():
    dp = pd.read_csv(OUT / "dp_features_clean.csv")
    players = pd.read_csv(OUT / "players.csv")
    folds = pd.read_csv(OUT / "folds.csv")

    dp = dp.loc[dp[TARGET].notna()].copy()
    dp["requested"] = dp["requested"].astype(int)
    for c in BASE_CAT:
        dp[c] = dp[c].astype(str)

    models = {
        "dummy_mean": (None, None),
        "rf_baseline": (BASE_NUM, BASE_CAT),
        "rf_C_cluster": (BASE_NUM, BASE_CAT + ["cluster"]),
        # explicit arm x cluster interaction, so the forest can split on the combination directly
        "rf_C_interact": (BASE_NUM, BASE_CAT + ["cluster", "arm_x_cluster"]),
    }
    ARMS = sorted(dp["arm"].unique())
    res, preds, clus_rows, sils, cf_rows = [], [], [], [], []

    for r, col in enumerate(["fold_r0", "fold_r1", "fold_r2"]):
        for k in sorted(folds[col].unique()):
            test_ids = folds.loc[folds[col] == k, "player_id"]
            train_ids = folds.loc[folds[col] != k, "player_id"]
            cl, sil = fit_clusters(players, train_ids, test_ids)
            sils.append(sil)
            for pid, c in cl.items():
                clus_rows.append(dict(repeat=r, fold=k, player_id=pid, cluster=c,
                                      in_train=pid in set(train_ids)))

            d = dp.assign(cluster=dp.player_id.map(cl))
            d["arm_x_cluster"] = d["arm"] + "_c" + d["cluster"]
            tr = d.loc[d.player_id.isin(train_ids)]
            te = d.loc[d.player_id.isin(test_ids)]
            assert not set(tr.player_id) & set(te.player_id)
            if len(te) == 0:
                continue

            for name, (num, cat) in models.items():
                if name == "dummy_mean":
                    m = DummyRegressor(strategy="mean").fit(tr[[TARGET]], tr[TARGET])
                    p = m.predict(te[[TARGET]])
                else:
                    m = make_rf(num, cat).fit(tr[num + cat], tr[TARGET])
                    p = m.predict(te[num + cat])
                res.append(dict(model=name, repeat=r, fold=k, n_test=len(te),
                                **metrics(te[TARGET], p)))
                preds.append(pd.DataFrame(dict(model=name, repeat=r, fold=k,
                                               dp_id=te.dp_id.values,
                                               y_true=te[TARGET].values, y_pred=p)))
                # counterfactual: same test decision point, each arm in turn (arm was randomised)
                if name != "dummy_mean":
                    cf = pd.DataFrame(dict(model=name, repeat=r, fold=k, dp_id=te.dp_id.values,
                                           player_id=te.player_id.values,
                                           cluster=te.cluster.values, arm_actual=te.arm.values))
                    for a in ARMS:
                        te_a = te.assign(arm=a, arm_x_cluster=a + "_c" + te.cluster)
                        cf[f"pred_{a}"] = m.predict(te_a[num + cat])
                    cf_rows.append(cf)
            print(f"repeat {r} fold {k}: n_test={len(te)}  silhouette={sil:.3f}")

    res = pd.DataFrame(res)
    res.to_csv(OUT / "C_results.csv", index=False)
    pd.concat(preds).to_csv(OUT / "C_predictions.csv", index=False)
    pd.concat(cf_rows).to_csv(OUT / "C_counterfactual.csv", index=False)
    clus = pd.DataFrame(clus_rows)
    clus.to_csv(OUT / "C_clusters.csv", index=False)

    summ = res.groupby("model")[["MAE", "RMSE", "R2"]].agg(["mean", "std"]).round(4)

    # cluster profile on ALL players (descriptive only, not used for modelling)
    imp = SimpleImputer(strategy="median").fit(players[CLUSTER_FEATS])
    Xall = StandardScaler().fit_transform(imp.transform(players[CLUSTER_FEATS]))
    km = KMeans(n_clusters=N_CLUSTERS, n_init=10, random_state=SEED).fit(Xall)
    prof = players.assign(cluster=km.labels_).groupby("cluster")[CLUSTER_FEATS].median()
    prof.insert(0, "n_players", np.bincount(km.labels_))

    # how stable is a player's cluster across the 15 folds?
    stab = clus.groupby("player_id").cluster.agg(lambda s: s.value_counts(normalize=True).iloc[0])

    text = (
        f"Part C results ({len(res) // len(models)} folds, target={TARGET})\n\n{summ}\n\n"
        f"KMeans k={N_CLUSTERS} silhouette on training players: "
        f"mean={np.mean(sils):.3f} std={np.std(sils, ddof=1):.3f}\n"
        f"Cluster stability (share of folds a player gets their modal cluster): "
        f"mean={stab.mean():.3f}, min={stab.min():.3f}\n\n"
        f"Descriptive cluster profile, fit on all 37 players (medians, NOT used in CV):\n"
        f"{prof.round(3).to_string()}\n"
    )
    (OUT / "C_summary.txt").write_text(text, encoding="utf-8")
    print("\n" + text)


if __name__ == "__main__":
    main()
