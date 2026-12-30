"""A route: traditional ML. Run from the project root:  python analysis/run_A.py"""
import warnings; warnings.filterwarnings("ignore")
from pathlib import Path
import numpy as np, pandas as pd
from sklearn.tree import DecisionTreeRegressor
from sklearn.linear_model import Ridge
from common import *

OUT = Path("analysis/out"); REPS = ["fold_r0", "fold_r1", "fold_r2"]
d = load(); X_ALL = BASE_NUM + ["arm"]

def pipe(est, num=BASE_NUM, cat=("arm",), scale=False):
    steps = [("i", SimpleImputer(strategy="median", add_indicator=True))] + ([("s", StandardScaler())] if scale else [])
    from sklearn.pipeline import Pipeline as P
    pre = ColumnTransformer([("num", P(steps), list(num)), ("cat", OneHotEncoder(handle_unknown="ignore"), list(cat))])
    return Pipeline([("pre", pre), ("m", est)])

RF = lambda: RandomForestRegressor(n_estimators=300, max_depth=8, min_samples_leaf=5, max_features=0.5, random_state=42, n_jobs=-1)
MODELS = {
    "Dummy": lambda: DummyRegressor(strategy="mean"),
    "Ridge": lambda: pipe(Ridge(alpha=10), scale=True),
    "DecisionTree_d3": lambda: pipe(DecisionTreeRegressor(max_depth=3, min_samples_leaf=5, random_state=42)),
    "DecisionTree_d5": lambda: pipe(DecisionTreeRegressor(max_depth=5, min_samples_leaf=5, random_state=42)),
    "DecisionTree_d8": lambda: pipe(DecisionTreeRegressor(max_depth=8, min_samples_leaf=5, random_state=42)),
    "RandomForest_A": lambda: make_model(BASE_NUM),
    "RandomForest_A_noArm": lambda: make_model(BASE_NUM, cat_cols=()),
}

def cv(name, target):
    rows, preds = [], []
    for r in REPS:
        for k in range(5):
            tr, te = d[d[r] != k], d[d[r] == k]
            cols = BASE_NUM if name.endswith("noArm") else X_ALL
            m = MODELS[name](); m.fit(tr[cols], tr[target]); p = m.predict(te[cols]); y = te[target].values
            rows.append(dict(model=name, target=target, repeat=r, fold=k, n_test=len(te), MAE=mean_absolute_error(y, p),
                             RMSE=np.sqrt(mean_squared_error(y, p)), R2=r2_score(y, p)))
            preds.append(pd.DataFrame(dict(model=name, repeat=r, fold=k, dp_id=te.dp_id.values, y_true=y, y_pred=p)))
    return pd.DataFrame(rows), pd.concat(preds)

# ---- 1) algorithm comparison + sensitivity on the raw-progress label ------------------------
res, oof = [], []
for tgt in ["y_label", "y_progress"]:
    for n in MODELS:
        r, p = cv(n, tgt); res.append(r)
        if tgt == "y_label": oof.append(p)
R = pd.concat(res); R.to_csv(OUT / "A_results.csv", index=False)
pd.concat(oof).to_csv(OUT / "A_predictions.csv", index=False)
S = R.groupby(["target", "model"], sort=False)[["MAE", "RMSE", "R2"]].agg(["mean", "std"]).round(3)
print("\n=== 1) Algorithm comparison (15 test folds, mean/std) ==="); print(S)

# ---- 2) does knowing the hint type help? (paired by fold) -------------------------------------
a = R[(R.model == "RandomForest_A") & (R.target == "y_label")].reset_index(drop=True)
b = R[(R.model == "RandomForest_A_noArm") & (R.target == "y_label")].reset_index(drop=True)
diff = a.MAE - b.MAE
print("\n=== 2) With arm minus without arm (MAE; negative = arm helps) ===")
print(f"mean {diff.mean():.4f}  sd {diff.std():.4f}  folds where arm helps: {(diff < 0).sum()}/15")

# ---- 3) grouped permutation importance (test folds, 5 shuffles) --------------------------------
GROUPS = {"state": ["n_disks", "dist_frac", "move_frac", "moves_since_progress"],
          "time": ["pause_ms", "since_last_move_ms"],
          "cumulative": ["illegal_rate_so_far", "reverse_rate_so_far", "revisit_rate_so_far"],
          "recent5": ["last5_reverse_cnt", "last5_revisit_cnt", "last5_mean_pause_ms", "last5_progress", "last5_illegal_cnt"],
          "arm": ["arm"]}
rng = np.random.default_rng(42); imp = []
for r in REPS:
    for k in range(5):
        tr, te = d[d[r] != k], d[d[r] == k]
        m = make_model(BASE_NUM); m.fit(tr[X_ALL], tr[TARGET]); base = mean_absolute_error(te[TARGET], m.predict(te[X_ALL]))
        for g, cols in GROUPS.items():
            inc = []
            for _ in range(5):
                t2 = te.copy(); idx = rng.permutation(len(t2)); t2[cols] = t2[cols].values[idx]
                inc.append(mean_absolute_error(te[TARGET], m.predict(t2[X_ALL])) - base)
            imp.append(dict(group=g, repeat=r, fold=k, mae_increase=np.mean(inc)))
I = pd.DataFrame(imp); I.to_csv(OUT / "A_importance.csv", index=False)
print("\n=== 3) Grouped permutation importance (MAE increase when shuffled) ===")
print(I.groupby("group").mae_increase.agg(["mean", "std"]).round(4).sort_values("mean", ascending=False))

# ---- 4) offline policy evaluation: Random vs model hint (doubly robust) ------------------------
ARMS = ["none", "review", "subgoal", "planning"]; dd = d[~d.requested].reset_index(drop=True)
rows = []
for r in REPS:
    for k in range(5):
        tr, te = dd[dd[r] != k], dd[dd[r] == k]
        m = make_model(BASE_NUM); m.fit(tr[X_ALL], tr[TARGET])
        mu = np.column_stack([m.predict(te[BASE_NUM].assign(arm=a)) for a in ARMS])
        o = pd.DataFrame(mu, columns=[f"mu_{a}" for a in ARMS]); o["dp_id"] = te.dp_id.values; o["repeat"] = r
        o["player_id"] = te.player_id.values; o["arm"] = te.arm.values; o["p"] = te.arm_prob.values; o["y"] = te[TARGET].values
        rows.append(o)
O = pd.concat(rows)
def contrib(o, q):                       # q: (n,4) policy probabilities; returns per-row DR contribution
    M = o[[f"mu_{a}" for a in ARMS]].values; ai = o.arm.map({a: i for i, a in enumerate(ARMS)}).values
    n = np.arange(len(o)); w = q[n, ai] / o.p.values
    return (q * M).sum(1) + w * (o.y.values - M[n, ai])
n = len(O); policies = {"Random": np.full((n, 4), .25)}
for i, a in enumerate(ARMS): policies[f"Always {a}"] = np.eye(4)[np.full(n, i)]
policies["A model policy"] = np.eye(4)[O[[f"mu_{a}" for a in ARMS]].values.argmax(1)]
C = pd.DataFrame({k: contrib(O, q) for k, q in policies.items()}); C["dp_id"] = O.dp_id.values; C["player_id"] = O.player_id.values
C = C.groupby(["dp_id", "player_id"], as_index=False).mean()        # average the 3 repeats per DP
names = list(policies); val = C[names].mean()
players = C.player_id.unique(); byp = {p: g for p, g in C.groupby("player_id")}
rs = np.random.default_rng(42); bs = []
for _ in range(2000):
    g = pd.concat([byp[p] for p in rs.choice(players, len(players))]); bs.append(g[names].mean())
bs = pd.DataFrame(bs); out = pd.DataFrame({"DR_value": val})
out["vs_Random"] = val - val["Random"]
out["CI_lo"] = (bs.sub(bs["Random"], axis=0)).quantile(.025); out["CI_hi"] = (bs.sub(bs["Random"], axis=0)).quantile(.975)
out.round(3).to_csv(OUT / "A_policy_eval.csv")
print(f"\n=== 4) Offline policy evaluation ({len(C)} automatic decision points, {len(players)} players; DR estimator) ===")
print(out.round(3))
print("\nSaved: A_results.csv, A_predictions.csv, A_importance.csv, A_policy_eval.csv in analysis/out/")