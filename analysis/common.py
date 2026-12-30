import numpy as np, pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.dummy import DummyRegressor
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.cluster import KMeans
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

BASE_NUM = ["n_disks","dist_frac","move_frac","moves_since_progress","pause_ms","since_last_move_ms",
            "illegal_rate_so_far","reverse_rate_so_far","revisit_rate_so_far",
            "last5_reverse_cnt","last5_revisit_cnt","last5_mean_pause_ms","last5_progress","last5_illegal_cnt"]
SKILL_NUM = ["optimal_rate_so_far","last5_optimal_rate","last10_optimal_rate","subgoal_disk_frac","n_on_goal",
             "prior_games","prior_solved_rate","prior_optimal_rate","prior_excess_ratio","prior_illegal_rate","prior_median_pause_ms"]
PCOLS = ["optimal_rate","reverse_rate","revisit_rate","illegal_rate","median_pause_ms","excess_ratio_solved"]
TARGET = "y_label"

def load():
    d = pd.read_csv("analysis/out/dp_features_clean.csv")
    f = pd.read_csv("analysis/out/folds.csv")[["player_id","fold_r0","fold_r1","fold_r2"]]
    return d.merge(f, on="player_id")

def make_model(num_cols, cat_cols=("arm",)):
    pre = ColumnTransformer([
        ("num", SimpleImputer(strategy="median", add_indicator=True), list(num_cols)),
        ("cat", OneHotEncoder(handle_unknown="ignore"), list(cat_cols))])
    rf = RandomForestRegressor(n_estimators=300, max_depth=8, min_samples_leaf=5,
                               max_features=0.5, random_state=42, n_jobs=-1)
    return Pipeline([("pre", pre), ("rf", rf)])

def add_cluster(tr, te, players, k=3):
    """fit K-Means ONLY on training-fold players, then assign test players"""
    P = players.set_index("player_id")[PCOLS]
    ptr = P.loc[tr.player_id.unique()]
    imp = SimpleImputer(strategy="median").fit(ptr)
    sc = StandardScaler().fit(imp.transform(ptr))
    km = KMeans(n_clusters=k, n_init=10, random_state=42).fit(sc.transform(imp.transform(ptr)))
    cl = pd.Series(km.predict(sc.transform(imp.transform(P))), index=P.index).astype(str)
    return tr.assign(cluster=tr.player_id.map(cl)), te.assign(cluster=te.player_id.map(cl))

def run_cv(d, num_cols, cat_cols=("arm",), name="model", players=None, dummy=False):
    rows, oof = [], []
    for r in ["fold_r0","fold_r1","fold_r2"]:
        for k in range(5):
            tr, te = d[d[r] != k], d[d[r] == k]
            if players is not None:
                tr, te = add_cluster(tr, te, players)
            m = DummyRegressor(strategy="mean") if dummy else make_model(num_cols, cat_cols)
            X = list(num_cols) + list(cat_cols)
            m.fit(tr[X], tr[TARGET]); p = m.predict(te[X])
            y = te[TARGET].values
            rows.append(dict(model=name, repeat=r, fold=k, n_test=len(te),
                             MAE=mean_absolute_error(y, p), RMSE=np.sqrt(mean_squared_error(y, p)), R2=r2_score(y, p)))
            oof.append(pd.DataFrame(dict(model=name, repeat=r, fold=k, dp_id=te.dp_id.values, y_true=y, y_pred=p)))
    return pd.DataFrame(rows), pd.concat(oof)
