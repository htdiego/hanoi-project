# Data

The data files are **not in this repository**. They were submitted with the final report as `Group18_data.zip`; extract it into the project root to restore the paths below.

## Source

`raw/hanoi-collect-2026-12-06T16-12-01-692Z.jsonl` is the complete export of the formal study from Cloud Firestore: 12,890 events, 37 players and 113 games, collected from 27 November to 4 December 2026. Each line is one JSON event. Pilot sessions are not included.

## Privacy and permitted use

Players took part voluntarily after agreeing to the consent text in `src/study.json`. No name, student ID or e-mail address was collected, and all identifiers are random UUIDs. The consent covers **analysis within this project only**. Please do not redistribute the data or use it for other purposes.

## Event types

| `type` | Content |
|---|---|
| `session_start`, `session_end` | Consent, device and input type, configuration snapshot, ending reason |
| `game_start`, `game_end` | Disk count, attempt number, outcome, move counts, active duration |
| `move` | Disk, pegs, legality, state and distance before and after, timing, reversal, revisit count |
| `decision_point` | Trigger, state, distance, pause, hint probabilities, random draw, assigned hint (`arm`) |
| `hint_shown`, `hint_dismissed`, `hint_requested` | Hint text and parameters, dismissal reason, player requests |
| `visibility` | Switches between background and foreground |

`config_hash` separates two periods. On 1 December the limit of three requested hints per game was removed (`fnv1a32-15ca33d2` before, `fnv1a32-29a53619` after). Automatic hints were not affected.

## Processed tables (`analysis/out/`, also in the zip file)

| File | One row per | Rows |
|---|---|---|
| `dp_features_all.csv` | decision point, including excluded ones | 881 |
| `dp_features_clean.csv` | decision point used for modeling | 692 |
| `games.csv` | game | 113 |
| `players.csv` | player | 37 |
| `folds.csv` | player, with the fold in each of three repeats | 37 |
| `A_predictions.csv` | prediction of each Model A variant on the test folds | 14,532 |

Main columns of the decision-point tables:

| Column | Meaning |
|---|---|
| `arm`, `arm_prob` | Assigned hint (`none`, `review`, `subgoal`, `planning`) and its probability |
| `requested` | True if the player asked for the hint; these rows are not used to compare hints or policies |
| `dist`, `dist_frac` | Shortest distance to the goal, absolute and relative to the optimal solution |
| `last5_*`, `*_so_far`, `prior_*` | Behavior in the last five moves, in the game so far, and in earlier games |
| `y_label` | Label: progress − 0.5 × revisits − 0.5 × reversals over the next (up to) five legal moves |
| `y_progress` | Progress only |
| `y_*`, `fut_*`, `exposure_ms`, `dismissed_by` | Observed **after** the decision point; never use them as model inputs |
