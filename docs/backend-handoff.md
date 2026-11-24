# 河內塔前後端串接說明

目前版本為 0.13.0-pilot。本文件描述現有前端與建議的交接介面，尚未連線 Firebase，也未達正式收集資料的驗收條件。

## 目前可用的前端

- React、TypeScript、Vite，支援 3 到 5 盤。
- 開局、完成、主動結束、重新開始與 600 秒超時。
- 本機匿名玩家代碼；重新整理沿用 player_id，重新開啟建立新 session_id。
- 換下一位玩家會結束原 session、產生新 player_id/session_id，保留既有事件。
- 本機 localStorage 保存事件，匯出累積 JSONL；目前沒有待送佇列、伺服器確認或重送功能。
- 所有資料固定 is_pilot=true、is_practice=true，mode=prototype，提示文字為依幼教系想法整理的版本，尚待教師審核。

## 分工與需要後端提供的資料

| 前端負責 | 後端同學負責 |
|---|---|
| 遊戲操作、提示呈現與事件產生 | Firebase 專案及資料儲存設計 |
| 串接匿名登入，顯示保存/傳送狀態 | 啟用匿名登入、提供前端初始化設定與測試環境 |
| 建立本機待送佇列、收到確認後標記送達 | 訂定寫入權限、資料驗證及去重/重送回應方式 |
| 匿名玩家切換操作 | 確認共享裝置換玩家時的匿名登入生命週期 |
| 保留事件原始內容及匯出 | 指定資料保管人與管理者匯出方式 |

後端交接時請提供：專案識別與前端初始化設定、採用 SDK 或 API 的方式、測試資料儲存位置、事件文件路徑、匿名身分和 player_id 的對應規則，以及批次送出成功/失敗的確認格式。前端不需要管理者私鑰或服務帳戶金鑰。

## 身分與事件識別

player_id 是研究用匿名代碼，目前尚非 Firebase UID。正式接入時，需要明確決定兩者如何對應，並由後端驗證寫入者有權提交該玩家事件。不能僅相信瀏覽器傳來的 player_id。

- session_id：一次頁面載入或換玩家後的流程。
- game_id：一局的 UUID；session 層級事件為 null。
- event_id：每筆事件的 UUID。
- seq：同 session 從 1 遞增；新的 session 重新計數。
- attempt_no：目前在 session 內遞增，跨重新整理不保留。

依原規格，以 session_id 加 seq 作為伺服器文件識別。重送必須沿用原始事件及識別碼，不可重新產生 UUID 或 seq。需與後端一起處理「第一次已寫入但回應遺失」的情況；僅允許新增的規則，不代表重送既有文件會自動成功。

## 共通事件欄位

| 欄位 | 型別 | 說明 |
|---|---|---|
| event_id, player_id, session_id | string | UUID |
| game_id | string 或 null | 局識別碼 |
| seq | number | session 內序號 |
| type | string | 下表事件類型 |
| t_client | string | UTC ISO 時間 |
| t_mono_ms | number | 頁面內單調時間，毫秒；不同 session 不直接相減 |
| app_version | string | 前端版本 |
| config_hash | string | 設定辨識碼，非安全驗證碼 |
| is_pilot, is_practice | boolean | 目前固定 true |

## 事件內容

| type | 目前專屬欄位 |
|---|---|
| session_start | mode, config 完整快照, identity_source, identity_persistent |
| game_start | n_disks, attempt_no, start_state, mode, optimal_total |
| move | disk, from_peg, to_peg, is_legal, move_idx, state_before, state_after, dist_before, dist_after, is_optimal, is_reverse, visit_count_after, hint_visible，以及下述時間欄位 |
| decision_point | dp_id, move_idx, trigger_reasons, state, dist, pause_ms, moves_since_progress, probs, arm, rng_draw, is_demo |
| hint_requested | dp_id, is_demo；此為前端增加的事件 |
| hint_shown | dp_id, arm, text_id, text_rendered, params, is_demo |
| hint_dismissed | dp_id, by, is_demo；by 為 timeout/move/restart/game_end |
| visibility | state：hidden 或 visible |
| game_end | outcome：solved/abandoned/timeout；n_legal_moves, n_illegal_attempts, n_requests, active_duration_ms；部分情況有 reason |
| session_end | reason，目前只在換玩家時記錄 player_changed |

盤面字串按「1 號盤、2 號盤……」的順序表示所在柱，0=A、1=B、2=C。不合法移動 state_before=state_after，move_idx=null。

### 時間欄位

- t_pick_ms、t_drop_ms：選取來源與點選目的柱的時間。
- pause_before_ms：開局/上次操作結束/提示逾時消失，到本次選取的停頓，扣除背景時間。
- hidden_ms_in_pause：上述停頓扣除的背景時間。
- operation_duration_ms：選取到放下的總時間。
- active_operation_ms：選取到放下扣除背景後的時間。
- hidden_ms_in_operation：操作期間的背景時間。
- active_duration_ms：本局扣除背景後的時間。目前 600 秒超時依單調時鐘的總經過時間判斷，包含背景；回到頁面後會檢查是否超時。

這些是行為時間，不能直接等同真實思考時間。取消選取尚無獨立事件，因此目前事件不能完整重建所有選取操作。

## 建議傳送介面 尚未實作

建議前端一次提交一批原始事件，後端回傳「哪些事件已確認保存」。可透過 SDK 適配器或 API 實現，先共同確認介面，不把網址寫死。

```ts
type UploadResult = {
  acceptedEventIds: string[]
  rejected: { eventId: string; retryable: boolean; code: string }[]
}
```

只有 acceptedEventIds 可標記送達；拒絕或未出現在回應的事件仍保留。網路斷線或回應遺失不刪資料。永久拒絕要顯示錯誤供處理，不能無限靜默重試。以上為提案，後端確認後才實作。

## 正式資料收集前待完成

1. 提示文字由團隊審核。subgoal 已改為規格第 7 節的子目標算法，有三種句型（text_id：subgoal-range-v1、subgoal-single-v1、subgoal-move-v1），分析時視為同一個 arm；`hint_shown.params` 會記 `kind`、`k`、`peg`。review 為 review-v1，planning 為 planning-v1。提示文字已納入 `config_hash`，改文字會讓 hash 改變。
2. consent 與正式玩家流程；目前未取得或記錄正式同意，不能把試玩紀錄當正式資料。
3. IndexedDB 待送佇列、重送、送達確認、Firebase 匿名登入與權限驗證。
4. 補 session_start 的裝置/輸入方式，game_order_index，以及關頁/重新載入造成的不完整局處理。
5. 資料保存量成長、儲存額滿、多分頁同時試玩與匯出資料的權限。
6. 試玩與正式資料的區分；既有舊版本資料保持原樣，缺少欄位不可當作零值補入。
7. 全流程驗證：10 分鐘超時、離線後補送、相同事件重送不重複、不同玩家不能冒用他人代碼。

## 對接時先測的案例

- 同一玩家重新整理後 player_id 保持、session_id 更新。
- 結束或重新開始，每局只有一筆 game_end。
- 換玩家後 player_id/session_id 更新，舊紀錄不變。
- 斷網仍能繼續玩，恢復後 seq 無缺漏。
- 重送相同批次，伺服器事件數不增加。
- 含 none 的 decision_point 仍需保存，不要求存在 hint_shown。
- 共享裝置換玩家後，前一玩家未送資料仍以其原始身分正確處理，不改成新玩家。
