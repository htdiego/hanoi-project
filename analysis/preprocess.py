#!/usr/bin/env python3
"""Tower of Hanoi hint-data preprocessing.

Input : data/raw/hanoi-collect-*.jsonl   (one Firestore `event` map per line)
Output: analysis/out/
    dp_features_all.csv    one row per decision point (every DP, with quality flags)
    dp_features_clean.csv  analysis-ready subset (see CLEAN RULE below)
    games.csv              one row per game
    players.csv            one row per player (for K-Means / skill estimation)
    summary.txt            counts and sanity checks

Usage:
    python analysis/preprocess.py            # uses the export in data/raw/
    python analysis/preprocess.py <file> --out analysis/out --only-hash fnv1a32-29a53619
    python analysis/preprocess.py <file> --exclude-before 2026-12-01T00:00:00Z

Label (same definition as the data-collection design):
    progress  = dist at the decision point - dist after the k-th following legal move
                (k = up to 5; the window is cut short at the end of the game)
    label     = progress - 0.5 * n_repeat_visits - 0.5 * n_reversals     (in the window)
Raw components are kept so the label can be redefined without re-running anything.

Features only use information available BEFORE the decision point (no leakage).
Columns starting with `y_` / `fut_` look into the future: they are labels, never inputs.

CLEAN RULE: first DP at a board position within a game (later DPs at the same position are
repeats that contaminate the `none` arm), at least 1 legal move already made, at least 1
legal move afterwards (label exists), no `review_empty` hint, and no seq gap in that game.
"""
import argparse
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd

WINDOW = 5
PEN_REPEAT = 0.5
PEN_REVERSE = 0.5
GOAL_PEG = 2


def load(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def mean(xs):
    xs = list(xs)
    return float(np.mean(xs)) if xs else np.nan


def parse_state(s):
    return [int(x) for x in s.split(",")]


def state_feats(state, n):
    pegs = parse_state(state)
    out = {f"peg_count_{p}": pegs.count(p) for p in range(3)}
    out["largest_disk_peg"] = pegs[n - 1]
    out["n_on_goal"] = pegs.count(GOAL_PEG)
    not_goal = [d + 1 for d, p in enumerate(pegs) if p != GOAL_PEG]
    sub = max(not_goal) if not_goal else 0  # subgoal disk = largest disk not on the goal peg
    out["subgoal_disk"] = sub
    out["subgoal_disk_frac"] = sub / n if n else np.nan
    out["subgoal_disk_peg"] = pegs[sub - 1] if sub else -1
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("jsonl", nargs="?", default="data/raw/hanoi-collect-2026-12-06T16-12-01-692Z.jsonl")
    ap.add_argument("--out", default="analysis/out")
    ap.add_argument("--only-hash", default=None, help="keep only this config_hash")
    ap.add_argument("--exclude-before", default=None, help="drop events with t_client before this ISO time")
    args = ap.parse_args()

    ev = load(args.jsonl)
    n_raw = len(ev)
    if args.exclude_before:
        ev = [e for e in ev if e["t_client"] >= args.exclude_before]
    if args.only_hash:
        ev = [e for e in ev if e["config_hash"] == args.only_hash]
    ev = [e for e in ev if not e.get("is_pilot") and not e.get("is_practice")]
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    log = [f"input file: {args.jsonl}", f"events read: {n_raw}, kept after filters: {len(ev)}"]

    # ---- sessions: seq gaps and request cap ------------------------------------------------
    by_session = defaultdict(list)
    for e in ev:
        by_session[e["session_id"]].append(e)
    missing_seq = {}  # session -> set of missing seq numbers
    req_cap = {}
    for s, l in by_session.items():
        seqs = {e["seq"] for e in l}
        missing_seq[s] = set(range(min(seqs), max(seqs) + 1)) - seqs
        st = [e for e in l if e["type"] == "session_start"]
        req_cap[s] = st[0]["config"].get("max_requests_per_game") if st and st[0].get("config") else np.nan
    log.append(f"sessions: {len(by_session)}, with seq gaps: {sum(1 for v in missing_seq.values() if v)}")

    # ---- group by game -----------------------------------------------------------------------
    games = defaultdict(list)
    for e in ev:
        if e.get("game_id"):
            games[e["game_id"]].append(e)
    for g in games.values():
        g.sort(key=lambda e: e["seq"])

    # per-game summaries (needed first for "prior games" skill features)
    game_rows = {}
    for gid, evs in games.items():
        st = [e for e in evs if e["type"] == "game_start"]
        if not st:
            continue
        st = st[0]
        en = [e for e in evs if e["type"] == "game_end"]
        en = en[0] if en else None
        mv = [e for e in evs if e["type"] == "move"]
        legal = [m for m in mv if m["is_legal"]]
        ill = [m for m in mv if not m["is_legal"]]
        sess = st["session_id"]
        lo, hi = evs[0]["seq"], evs[-1]["seq"]
        gap = any(lo <= x <= hi for x in missing_seq[sess])
        n_dp = sum(e["type"] == "decision_point" for e in evs)
        game_rows[gid] = dict(
            game_id=gid, player_id=st["player_id"], session_id=sess, config_hash=st["config_hash"],
            req_cap=req_cap[sess], t_start=st["t_client"], n_disks=st["n_disks"],
            attempt_no=st.get("attempt_no"), game_order_index=st.get("game_order_index"),
            optimal_total=st["optimal_total"], outcome=en["outcome"] if en else "no_end_event",
            game_complete=en is not None, n_legal=len(legal), n_illegal=len(ill),
            excess_ratio=len(legal) / st["optimal_total"], n_decision_points=n_dp,
            n_requests=en["n_requests"] if en else sum(e["type"] == "hint_requested" for e in evs),
            active_duration_ms=en["active_duration_ms"] if en else np.nan,
            optimal_rate=mean(m["is_optimal"] for m in legal),
            reverse_rate=mean(m["is_reverse"] for m in legal),
            revisit_rate=mean(m["visit_count_after"] > 1 for m in legal),
            illegal_rate=len(ill) / max(1, len(mv)),
            median_pause_ms=float(np.median([m["pause_before_ms"] for m in legal])) if legal else np.nan,
            has_seq_gap=gap,
        )
    games_df = pd.DataFrame(game_rows.values()).sort_values(["player_id", "t_start"]).reset_index(drop=True)
    games_df["player_game_no"] = games_df.groupby("player_id").cumcount() + 1

    prior = {}  # game_id -> dict of skill features from this player's EARLIER games
    for pid, gdf in games_df.groupby("player_id"):
        done = []
        for _, r in gdf.iterrows():
            prior[r["game_id"]] = dict(
                prior_games=len(done),
                prior_solved_rate=mean(d["outcome"] == "solved" for d in done),
                prior_optimal_rate=mean(d["optimal_rate"] for d in done if not np.isnan(d["optimal_rate"])),
                prior_excess_ratio=mean(d["excess_ratio"] for d in done),
                prior_illegal_rate=mean(d["illegal_rate"] for d in done),
                prior_median_pause_ms=mean(d["median_pause_ms"] for d in done if not np.isnan(d["median_pause_ms"])),
            )
            done.append(r)

    # ---- decision points ---------------------------------------------------------------------
    rows = []
    dist_mismatch = 0
    for gid, evs in games.items():
        if gid not in game_rows:
            continue
        gr = game_rows[gid]
        n = gr["n_disks"]
        start = [e for e in evs if e["type"] == "game_start"][0]
        legal = [e for e in evs if e["type"] == "move" and e["is_legal"]]
        illegal = [e for e in evs if e["type"] == "move" and not e["is_legal"]]
        dps = [e for e in evs if e["type"] == "decision_point"]
        shown = {e["dp_id"]: e for e in evs if e["type"] == "hint_shown"}
        dism = {e["dp_id"]: e for e in evs if e["type"] == "hint_dismissed"}
        reqd = {e["dp_id"] for e in evs if e["type"] == "hint_requested"}
        hidden_ev = [e for e in evs if e["type"] == "visibility" and e.get("state") == "hidden"]
        seen_pos = defaultdict(int)
        prev_dps = []
        for dp in dps:
            s = dp["seq"]
            lb = [m for m in legal if m["seq"] < s]
            fut = [m for m in legal if m["seq"] > s][:WINDOW]
            ib = [m for m in illegal if m["seq"] < s]
            nl = len(lb)
            expect = lb[-1]["dist_after"] if lb else gr["optimal_total"]
            if expect != dp["dist"]:
                dist_mismatch += 1
            r = dict(
                dp_id=dp["dp_id"], game_id=gid, player_id=gr["player_id"], session_id=gr["session_id"],
                config_hash=gr["config_hash"], req_cap=gr["req_cap"], t_client=dp["t_client"],
                n_disks=n, optimal_total=gr["optimal_total"], game_order_index=gr["game_order_index"],
                attempt_no=gr["attempt_no"], player_game_no=int(games_df.loc[games_df.game_id == gid, "player_game_no"].iloc[0]),
                n_legal_before=nl, move_idx=dp["move_idx"], move_frac=nl / gr["optimal_total"],
                dist=dp["dist"], dist_frac=dp["dist"] / gr["optimal_total"],
                pause_ms=dp["pause_ms"], moves_since_progress=dp["moves_since_progress"],
                trigger=("request" if dp["dp_id"] in reqd else ",".join(dp["trigger_reasons"])),
                requested=dp["dp_id"] in reqd,
            )
            r.update(state_feats(dp["state"], n))
            r["state"] = dp["state"]
            # --- history inside the game (past only) ---
            r["time_in_game_ms"] = dp["t_mono_ms"] - start["t_mono_ms"]
            r["since_last_move_ms"] = dp["t_mono_ms"] - (lb[-1]["t_mono_ms"] if lb else start["t_mono_ms"])
            r["n_illegal_before"] = len(ib)
            r["illegal_rate_so_far"] = len(ib) / max(1, nl + len(ib))
            r["optimal_rate_so_far"] = mean(m["is_optimal"] for m in lb)
            r["reverse_rate_so_far"] = mean(m["is_reverse"] for m in lb)
            r["revisit_rate_so_far"] = mean(m["visit_count_after"] > 1 for m in lb)
            r["median_pause_so_far_ms"] = float(np.median([m["pause_before_ms"] for m in lb])) if lb else np.nan
            r["n_hidden_before"] = sum(1 for h in hidden_ev if h["seq"] < s)
            for k in (5, 10):
                w = lb[-k:]
                r[f"last{k}_optimal_rate"] = mean(m["is_optimal"] for m in w)
                r[f"last{k}_reverse_cnt"] = sum(m["is_reverse"] for m in w)
                r[f"last{k}_revisit_cnt"] = sum(m["visit_count_after"] > 1 for m in w)
                r[f"last{k}_mean_pause_ms"] = mean(m["pause_before_ms"] for m in w)
                d_then = (w[0]["dist_before"] if w else dp["dist"])
                r[f"last{k}_progress"] = d_then - dp["dist"]
            lo = lb[-5]["seq"] if len(lb) >= 5 else 0
            r["last5_illegal_cnt"] = sum(1 for m in ib if m["seq"] > lo)
            r["n_prev_dp"] = len(prev_dps)
            r["n_prev_hints_shown"] = sum(1 for p in prev_dps if p["dp_id"] in shown)
            r["n_prev_requests"] = sum(1 for p in prev_dps if p["dp_id"] in reqd)
            r["prev_arm"] = prev_dps[-1]["arm"] if prev_dps else "start"
            r.update(prior[gid])
            # --- treatment ---
            r["arm"] = dp["arm"]
            r["arm_prob"] = dp["probs"].get(dp["arm"], np.nan)
            r["rng_draw"] = dp["rng_draw"]
            h = shown.get(dp["dp_id"])
            r["hint_shown"] = h is not None
            r["text_id"] = h["text_id"] if h else ""
            d = dism.get(dp["dp_id"])
            r["exposure_ms"] = (d["t_mono_ms"] - h["t_mono_ms"]) if (h and d) else np.nan
            r["dismissed_by"] = d.get("by") if d else ""
            # --- labels / future (never use as features) ---
            r["fut_n_moves"] = len(fut)
            if fut:
                prog = dp["dist"] - fut[-1]["dist_after"]
                rep = sum(m["visit_count_after"] > 1 for m in fut)
                rev = sum(m["is_reverse"] for m in fut)
                r.update(y_progress=prog, fut_repeats=rep, fut_reversals=rev,
                         y_label=prog - PEN_REPEAT * rep - PEN_REVERSE * rev,
                         fut_optimal_moves=sum(m["is_optimal"] for m in fut),
                         fut_next_move_optimal=fut[0]["is_optimal"],
                         y_progress_1=dp["dist"] - fut[0]["dist_after"])
            else:
                r.update(y_progress=np.nan, fut_repeats=np.nan, fut_reversals=np.nan, y_label=np.nan,
                         fut_optimal_moves=np.nan, fut_next_move_optimal=np.nan, y_progress_1=np.nan)
            r["y_label_pos"] = (r["y_label"] > 0) if fut else np.nan
            r["fut_window_full"] = len(fut) == WINDOW
            # --- quality flags ---
            key = (gid, nl)
            r["dp_rank_in_position"] = seen_pos[key]
            seen_pos[key] += 1
            r["is_review_empty"] = "empty" in r["text_id"]
            r["game_outcome"] = gr["outcome"]
            r["game_has_seq_gap"] = gr["has_seq_gap"]
            rows.append(r)
            prev_dps.append(dp)

    df = pd.DataFrame(rows).sort_values(["player_id", "t_client"]).reset_index(drop=True)
    clean = df[(df.dp_rank_in_position == 0) & (df.n_legal_before > 0) & (df.fut_n_moves >= 1)
               & (~df.is_review_empty) & (~df.game_has_seq_gap)].copy()

    # ---- players (for clustering / skill estimation) -----------------------------------------
    solved = games_df[games_df.outcome == "solved"]
    leg_w = games_df.n_legal.replace(0, np.nan)
    pl = games_df.groupby("player_id").apply(
        lambda g: pd.Series(dict(
            n_games=len(g), n_solved=int((g.outcome == "solved").sum()),
            solve_rate=(g.outcome == "solved").mean(), n_legal=int(g.n_legal.sum()),
            optimal_rate=np.average(g.optimal_rate.fillna(0), weights=g.n_legal.clip(lower=1)),
            reverse_rate=np.average(g.reverse_rate.fillna(0), weights=g.n_legal.clip(lower=1)),
            revisit_rate=np.average(g.revisit_rate.fillna(0), weights=g.n_legal.clip(lower=1)),
            illegal_rate=g.illegal_rate.mean(), median_pause_ms=g.median_pause_ms.median(),
            excess_ratio_solved=g[g.outcome == "solved"].excess_ratio.mean(),
            requests_per_game=g.n_requests.mean(), first_seen=g.t_start.min(),
            config_hashes=",".join(sorted(g.config_hash.unique())))),
        include_groups=False).reset_index()

    games_df.to_csv(out / "games.csv", index=False)
    df.to_csv(out / "dp_features_all.csv", index=False)
    clean.to_csv(out / "dp_features_clean.csv", index=False)
    pl.to_csv(out / "players.csv", index=False)

    log += [
        f"players: {df.player_id.nunique()} (with >=1 game: {games_df.player_id.nunique()})",
        f"games: {len(games_df)}  outcomes: {games_df.outcome.value_counts().to_dict()}",
        f"games per n_disks: {games_df.n_disks.value_counts().sort_index().to_dict()}",
        f"games with seq gap: {int(games_df.has_seq_gap.sum())}",
        f"decision points (all): {len(df)}",
        f"  dist at DP != dist after previous legal move (sanity, expect 0): {dist_mismatch}",
        f"  rank>0 repeats at same position: {int((df.dp_rank_in_position > 0).sum())}",
        f"  at move 0: {int((df.n_legal_before == 0).sum())}, review_empty: {int(df.is_review_empty.sum())}",
        f"  no future move (label NaN): {int((df.fut_n_moves == 0).sum())}",
        f"  full 5-move window: {int(df.fut_window_full.sum())}",
        f"decision points (clean): {len(clean)}  players: {clean.player_id.nunique()}",
        f"clean arm counts: {clean.arm.value_counts().to_dict()}",
        f"clean requested: {int(clean.requested.sum())}",
        f"clean by config_hash: {clean.config_hash.value_counts().to_dict()}",
        "clean y_label mean by arm:",
        clean.groupby("arm").y_label.agg(["count", "mean", "std"]).round(3).to_string(),
    ]
    (out / "summary.txt").write_text("\n".join(log) + "\n", encoding="utf-8")
    print("\n".join(log))


if __name__ == "__main__":
    main()
