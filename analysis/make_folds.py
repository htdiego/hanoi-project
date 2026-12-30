#!/usr/bin/env python3
"""Fixed player-level cross-validation folds shared by models A, B, C.

python analysis/make_folds.py            # writes analysis/out/folds.csv
Everybody MUST use these folds (never random row splits) so the three models are comparable.
fold_r0..r2 are three different 5-fold player partitions (repeat the CV 3x and average).
"""
import sys
from pathlib import Path
import numpy as np
import pandas as pd

K, REPEATS = 5, 3
out = Path(sys.argv[1] if len(sys.argv) > 1 else "analysis/out")
clean = pd.read_csv(out / "dp_features_clean.csv")
allp = pd.read_csv(out / "dp_features_all.csv")
w = clean.groupby("player_id").size()
players = pd.DataFrame({"player_id": sorted(allp.player_id.unique())})
players["n_clean_dp"] = players.player_id.map(w).fillna(0).astype(int)
for r in range(REPEATS):
    rng = np.random.default_rng(2026 + r)
    key = players.n_clean_dp * rng.uniform(0.75, 1.25, len(players)) + rng.uniform(0, 1e-3, len(players))
    order = players.assign(k=key).sort_values("k", ascending=False).index
    load = np.zeros(K); cnt = np.zeros(K)
    fold = pd.Series(-1, index=players.index)
    for i in order:                       # biggest players first -> least loaded fold
        j = int(np.lexsort((cnt, load))[0])
        fold[i] = j; load[j] += players.n_clean_dp[i]; cnt[j] += 1
    players[f"fold_r{r}"] = fold
players.to_csv(out / "folds.csv", index=False)
for r in range(REPEATS):
    g = players.groupby(f"fold_r{r}").agg(players=("player_id", "size"), dps=("n_clean_dp", "sum"))
    print(f"repeat {r}:", g.dps.tolist(), "players", g.players.tolist())
