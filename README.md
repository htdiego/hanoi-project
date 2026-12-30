# Learning Which Hint to Give in the Tower of Hanoi

Final project of Group 18, Machine Learning course, Fall 2026.

We built a web-based Tower of Hanoi game that shows a **randomly chosen hint** (none, review, subgoal or planning) whenever a player pauses for three seconds. From the logged games we train models that predict progress after a hint, and test offline whether choosing hints with these models would be better than giving them at random.

- Game: https://hanoi-collect.web.app
- Final report: [`report/`](report/)

![Overview of the study](figures/fig1_overview.png)

## Data access

**The player data are not in this repository.** They were submitted together with the final report as `Group18_data.zip`. Participants agreed that their data would be used for analysis within this project only, so we do not publish them.

To use the data, extract `Group18_data.zip` **into the project root**. It adds:

- `data/raw/` – the raw event log (12,890 events)
- `analysis/out/` – decision-point, game, player and fold tables, and the predictions of Model A
- `analysis/model_B/out/`, `analysis/model_C/part_C/out/` – the inputs and player-level outputs of Models B and C

The files are described in [`data/README.md`](data/README.md). Summary results without individual records are in `analysis/out/` of this repository.

## Results in brief

Data: 113 games from 37 university students; 692 decision points after cleaning, 667 of them automatic (randomized).

| Model | Input | MAE | R² | Policy value vs. random hints [95% CI] |
|---|---|---|---|---|
| Mean baseline | – | 2.769 | −0.035 | – |
| A | recent behavior | 2.468 | 0.101 | −0.339 [−0.624, −0.036] |
| B | A + 11 skill features | 2.462 | 0.112 | −0.055 [−0.294, 0.182] |
| C | A + K-Means player type | 2.464 | 0.110 | −0.178 [−0.414, 0.041] |

All models predict progress about 11% better than the baseline on unseen players, but none of them chooses better hints than random assignment. The study could detect only differences of about one label point; the report analyzes why.

## Repository structure

```
README.md, requirements.txt
report_analysis.py      comparison of A/B/C, policy evaluation, hint effects, diagnostics, figures
report/                 final report
figures/                figures of the report
data/                   description of the data (files are in Group18_data.zip)
analysis/
  preprocess.py         raw log -> decision-point, game and player tables
  make_folds.py         player-grouped folds shared by all models
  common.py             feature lists, model definition and cross-validation shared by all models
  run_A.py              Model A, comparison of algorithms, feature importance
  model_B/out/          Model B notebooks: skill features, ablation, alternative policy learners
  model_C/part_C/       Model C: K-Means player types
  check_solver.py       independent check of the shortest-distance table
  out/                  summary results; player-level tables come from Group18_data.zip
src/, public/           web game (React, TypeScript, Vite)
firestore.rules         validation and access rules of the database
scripts/                solver table generator and data export
tests/, *.test.ts       tests of the web game
docs/                   design, setup and deployment notes (in Chinese)
```

## Reproducing the results

Python 3.11 or newer. First extract `Group18_data.zip` into the project root (see [Data access](#data-access)), then run everything from there.

```bash
python -m venv .venv
.venv\Scripts\activate            # Windows;  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt

python analysis/check_solver.py   # 1. verify the shortest-distance table (3 to 7 disks)
python analysis/preprocess.py     # 2. raw log -> analysis/out/*.csv
python analysis/make_folds.py     # 3. player-grouped folds
python analysis/run_A.py          # 4. Model A                       (about 1 min)
python report_analysis.py         # 5. A/B/C comparison and figures  (about 2 min)
```

All random seeds are fixed. Steps 2 and 3 can be skipped, because their outputs are included in the zip file. Step 1 needs no player data.

Models B and C have their own instructions: run the five notebooks from `analysis/model_B/out/` in the order given in [its README](analysis/model_B/out/README.md), and run `c_cluster.py` followed by `c_analysis.py` in [`analysis/model_C/part_C/`](analysis/model_C/part_C/README.md).

| Result in the report | Produced by |
|---|---|
| Data set, features, label, folds | `preprocess.py`, `make_folds.py` |
| Table IV, algorithms and Model A; Fig. 4 | `run_A.py` → `out/A_*.csv` |
| Table IV, Models A, B and C | `report_analysis.py` → `out/report/prediction.csv` |
| Tables V and VIII (Model B) | notebooks in `analysis/model_B/out/` |
| Table VI (Model C) | scripts in `analysis/model_C/part_C/` |
| Table VII, Fig. 5 | `report_analysis.py` → `out/report/policy_outcome_*.csv` |
| Tables IX and X | `report_analysis.py` → `out/report/hint_effects*.csv` |
| Section VII, sensitivity checks | `report_analysis.py` → `out/report/diagnostics.txt`, `sensitivity.csv` |

## Running the game locally

Node.js 24.12 or newer and Java 21 or newer (for the Firebase emulators).

```bash
npm ci
npm run emulators     # terminal 1
npm run dev           # terminal 2, then open the address shown (usually http://localhost:5173)
```

Checks: `npm test`, `npm run lint`, `npm run build`, `npm run test:emulator`.

Study settings (disks, trigger, hint probabilities) are in `src/config.ts`, hint texts in `src/hints.json` and the consent text in `src/study.json`. Changing the settings also requires updating the snapshot in `firestore.rules`. See [`docs/backend-setup.md`](docs/backend-setup.md) for deployment and data export, and [`docs/requirements.md`](docs/requirements.md) for the design and its changes.

## Method in short

- **Randomization.** At each automatic decision point the four hint types have probability 0.25 each. The probability and the random draw are logged, which makes unbiased offline evaluation possible.
- **No leakage across players.** Folds are grouped by player, and all preprocessing is fitted on the training folds.
- **Policy evaluation.** Doubly robust estimates with player-level bootstrap intervals.

## Team

白騏菫, 呂柏叡, 陳昊廷, 盧昱辰, 藍紹庭. Individual contributions are listed in the final report.
