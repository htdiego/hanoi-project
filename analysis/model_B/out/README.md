# Route B notebooks and results

First extract `Group18_data.zip` into the project root; it adds the player-level input files, which are not in the public repository. Use this directory (`analysis/model_B/out/`) as the working directory for every notebook. Open JupyterLab from that directory, choose a Python kernel with the packages below, and run all cells in each notebook in the listed order. Keep the directory structure intact.

The notebooks retain the original saved cell outputs. Running them again overwrites their result files in their respective result directories. Use a separate extracted copy if you need to preserve the submitted results.

## Environment

- Saved notebook kernel metadata reports Python 3.11.17 (`datalab`). Select any Python 3.11 kernel with the required packages.
- Direct third-party imports across the five notebooks are NumPy, pandas, scikit-learn, Matplotlib, and IPython. JupyterLab and ipykernel provide the notebook runner and kernel.
- The saved output cells that report versions show pandas 3.0.6 and scikit-learn 1.9.1.
- Install the dependencies with `python -m pip install jupyterlab ipykernel ipython numpy pandas scikit-learn matplotlib`. From the extracted `out/` directory run `python -m jupyterlab`.
- The CSV and JSON inputs in `Group18_data.zip` are sufficient for these runs.

## Execution order

1. `B_Skill_Aware.ipynb`
   - Required inputs: `dp_features_clean.csv`, `folds.csv`
   - Output directory: `results/` (2 files)

2. `B_Skill_Aware_Extended.ipynb`
   - Required inputs: `dp_features_clean.csv`, `folds.csv`, `games.csv`, `raw_data/events.json`
   - Output directory: `extended_results/` (4 files)

3. `B_Skill_Aware_Ablation.ipynb`
   - Required inputs: `dp_features_clean.csv`, `folds.csv`, `extended_results/B_extended_features.csv`
   - Output directory: `ablation_results/` (8 files)
   - Optional cross-check inputs: results/B_predictions.csv and extended_results/B_extended_predictions.csv.

4. `B_Hint_Recommendation.ipynb`
   - Required inputs: `dp_features_clean.csv`, `dp_features_all.csv`, `folds.csv`, `raw_data/events.json`
   - Output directory: `hint_recommendation_results/` (15 files)
   - Optional cross-check inputs: results/B_predictions.csv.

5. `B_Hint_Recommendation_V2.ipynb`
   - Required inputs: `dp_features_clean.csv`, `dp_features_all.csv`, `folds.csv`, `raw_data/events.json`
   - Output directory: `hint_recommendation_v2_results/` (17 files)
   - Optional cross-check inputs: results/B_predictions.csv and hint_recommendation_results/policy_values.csv.

