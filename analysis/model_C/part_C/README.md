# Part C：玩家分群特徵（K-Means + Random Forest）

先用 K-Means 把玩家依整體行為分成 3 類，再把類別編號（`cluster`）加進組內共用的 Baseline（A）特徵，用 Random Forest 預測提示後 5 步的表現（`y_label`），看加了分群能不能預測得更準。另外分析不同類型的玩家對提示的反應是否不同，並用以玩家為單位的 bootstrap 做成對檢定。

## 資料夾內容

```
part_C/
├── README.md
├── c_cluster.py          # 第 1 步：交叉驗證、分群、模型訓練與評估
├── c_analysis.py         # 第 2 步：提示效果分析與成對檢定
└── out/
    ├── dp_features_clean.csv   # 輸入（組內前處理產生）
    ├── players.csv             # 輸入（組內前處理產生）
    ├── folds.csv               # 輸入（組內共用的切折）
    └── C_*.csv / C_*.txt       # 輸出（見下方）
```

## 執行順序與指令

先把 `Group18_data.zip` 解壓縮到專案根目錄，補齊玩家資料（資料不放在公開的 repo）。在 `analysis/model_C/part_C/` 資料夾內執行，**必須先跑 `c_cluster.py`，再跑 `c_analysis.py`**，因為第 2 支要讀第 1 支的輸出。

```bash
cd analysis/model_C/part_C
python c_cluster.py      # 約 1 分鐘
python c_analysis.py     # 約 11 分鐘（bootstrap 5000 次）
```

- 兩支程式都會讀寫程式所在位置底下的 `out/` 資料夾，不需要其他參數。
- 重跑會覆蓋 `out/` 裡原本的 `C_*` 輸出檔。
- Windows 主控台如果印中文出現亂碼，可改用 `python -X utf8 c_analysis.py`，不影響輸出檔。
- 時間是在一般筆電上實測的結果，會依電腦而不同。

## 讀取的檔案

| 程式 | 讀取 | 用途 |
|---|---|---|
| `c_cluster.py` | `out/dp_features_clean.csv` | 決策點資料：特徵與目標 `y_label` |
| | `out/players.csv` | 每位玩家的整體表現，用來分群 |
| | `out/folds.csv` | 依 `player_id` 分好的切折：3 次重複 × 5 折 = 15 折 |
| `c_analysis.py` | `out/dp_features_clean.csv` | 同上 |
| | `out/C_clusters.csv`、`out/C_counterfactual.csv`、`out/C_predictions.csv` | `c_cluster.py` 的輸出 |

## 輸出的檔案

**`c_cluster.py` 產生**

| 檔案 | 內容 |
|---|---|
| `C_results.csv` | 每個模型在每一折的結果：model, repeat, fold, n_test, MAE, RMSE, R2 |
| `C_predictions.csv` | 逐筆預測：model, repeat, fold, dp_id, y_true, y_pred（供成對比較）|
| `C_clusters.csv` | 每一折每位玩家被分到的群，以及當時是否在訓練集 |
| `C_counterfactual.csv` | 每個測試決策點把 `arm` 換成四種提示時的預測值 |
| `C_summary.txt` | 15 折的平均與標準差、silhouette、群號穩定度、各群樣貌 |

**`c_analysis.py` 產生**

| 檔案 | 內容 |
|---|---|
| `C_paired_test.csv` | 各模型與 RF Baseline 的成對比較：MAE / MSE 差、95% CI、p 值 |
| `C_arm_by_cluster.csv` | 各群內，每種提示減去 none 的 `y_label` 差與 95% CI |
| `C_uplift_model.csv` | 模型反事實預測：各群內每種提示比 none 多預測多少 |
| `C_arm_overall.csv` | 全部玩家的提示效果：`y_label`（權重 0 / 0.5 / 1）與「下一步是否最佳」|
| `C_analysis.txt` | 以上分析的完整文字輸出 |

模型名稱：`dummy_mean`（一律猜平均）、`rf_baseline`（Baseline A）、`rf_C_cluster`（A + cluster）、`rf_C_interact`（A + cluster + arm×cluster）。

## 使用的套件

只用到常見的資料科學套件，沒有額外的特殊套件。

| 套件 | 測試時的版本 | 用途 |
|---|---|---|
| Python | 3.11.4 | |
| pandas | 2.2.3 | 讀寫資料 |
| numpy | 2.0.2 | 數值計算、bootstrap |
| scikit-learn | 1.9.1 | KMeans、RandomForest、Pipeline、評估指標 |

```bash
pip install pandas numpy scikit-learn
```

與最終報告的關係：`C_arm_by_cluster.csv` 與 `C_arm_overall.csv` 使用全部 692 個決策點，包含 25 個玩家主動要求的提示。最終報告的 Table IX、X 只用 667 個隨機分配的自動提示，由專案根目錄的 `report_analysis.py` 產生，所以數字略有不同，結論相同。

## 重現性

- 所有隨機種子固定為 42：KMeans、RandomForest、bootstrap。
- 我在另一個空資料夾從頭重跑過一次，所有輸出檔的欄位與列數都相同，數值差異最大只有約 3×10⁻¹⁵。這是 Random Forest 平行運算（`n_jobs=-1`）造成的浮點誤差，四捨五入後的結果完全一致。

## 主要設定

- **分群**：用 `optimal_rate`, `reverse_rate`, `revisit_rate`, `illegal_rate`, `median_pause_ms`, `excess_ratio_solved` 這 6 個特徵，依序做中位數補值、StandardScaler、`KMeans(n_clusters=3, n_init=10, random_state=42)`。每一折都只用訓練折的玩家 fit，測試玩家再分到最近的群。
- **模型**：`RandomForestRegressor(n_estimators=300, max_depth=8, min_samples_leaf=5, max_features=0.5, random_state=42, n_jobs=-1)`。前處理放在 Pipeline 裡：數值欄位用 `SimpleImputer(strategy="median", add_indicator=True)`，類別欄位用 `OneHotEncoder(handle_unknown="ignore")`。
- **Baseline（A）特徵**：`n_disks`, `dist_frac`, `move_frac`, `moves_since_progress`, `pause_ms`, `since_last_move_ms`, `illegal_rate_so_far`, `reverse_rate_so_far`, `revisit_rate_so_far`, `last5_reverse_cnt`, `last5_revisit_cnt`, `last5_mean_pause_ms`, `last5_progress`, `last5_illegal_cnt`，再加類別欄位 `arm`。要換特徵，改 `c_cluster.py` 開頭的 `BASE_NUM` 和 `BASE_CAT`。
- **目標**：`y_label = y_progress − 0.5 × fut_repeats − 0.5 × fut_reversals`。
