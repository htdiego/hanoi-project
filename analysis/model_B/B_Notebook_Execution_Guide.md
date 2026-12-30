# B 路線 Notebook 執行指南

## 工作目錄

先把 `Group18_data.zip` 解壓縮到專案根目錄，補齊玩家資料（資料不放在公開的 repo），再進入 `analysis/model_B/out/`。

從這個 `out/` 開啟 JupyterLab，依下表順序開啟 Notebook，逐本選取 **Run All**。表內的輸入與輸出路徑都相對於這個工作目錄。重新執行會覆寫同名的結果檔，如需保留原始成果，可在另一份解壓副本中執行。

## Python 與套件

Notebook 核心資訊記錄為 Python **3.11.17**，核心顯示名稱為 `datalab`。有輸出版本資訊的 Notebook 留存紀錄為 **pandas 3.0.6** 及 **scikit-learn 1.9.1**。

- **程式直接使用的第三方套件**：`numpy`、`pandas`、`scikit-learn`、`matplotlib`、`ipython`。
- **執行環境**：`jupyterlab` 提供介面，`ipykernel` 提供 Python 核心。已經有可用的 Jupyter 環境時，選用已安裝上述套件的 Python 核心即可。

如需安裝套件與啟動 JupyterLab，在 `out/` 中執行：

```powershell
python -m pip install jupyterlab ipykernel ipython numpy pandas scikit-learn matplotlib
python -m jupyterlab
```

## 執行順序、輸入和結果

| 順序 | Notebook | 必要輸入 | 寫入的結果資料夾 |
| --- | --- | --- | --- |
| 1 | `B_Skill_Aware.ipynb` | `dp_features_clean.csv`、`folds.csv` | `results/` |
| 2 | `B_Skill_Aware_Extended.ipynb` | `dp_features_clean.csv`、`folds.csv`、`games.csv`、`raw_data/events.json` | `extended_results/` |
| 3 | `B_Skill_Aware_Ablation.ipynb` | `dp_features_clean.csv`、`folds.csv`、第 2 本產生的 `extended_results/B_extended_features.csv` | `ablation_results/` |
| 4 | `B_Hint_Recommendation.ipynb` | `dp_features_clean.csv`、`dp_features_all.csv`、`folds.csv`、`raw_data/events.json` | `hint_recommendation_results/` |
| 5 | `B_Hint_Recommendation_V2.ipynb` | `dp_features_clean.csv`、`dp_features_all.csv`、`folds.csv`、`raw_data/events.json` | `hint_recommendation_v2_results/` |

### 比對既有結果時額外讀取的檔案

以下檔案存在時，Notebook 會讀取它們做一致性檢查。

- **第 3 本**讀取 `results/B_predictions.csv` 與 `extended_results/B_extended_predictions.csv`。
- **第 4 本與第 5 本**讀取 `results/B_predictions.csv` 比對正式 B 的預測。
- **第 5 本**另讀取 `hint_recommendation_results/policy_values.csv`，比對 V1 與 V2 共用策略的估計值。

`Group18_data.zip` 包含所有必要的 CSV 與 `raw_data/events.json`。`policy_decisions.csv` 與 `policy_model_scores.csv` 是逐筆輸出，沒有附上，執行 Notebook 時會重新產生。
