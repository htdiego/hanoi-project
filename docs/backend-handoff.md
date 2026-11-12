# 河內塔前後端串接說明

版本：0.12.0-pilot。此版本已實作 Firebase 本機串接，雲端需另行部署。所有新事件固定 pilot/practice/prototype；尚未達正式研究收集條件。

## 已完成

- 3～5 盤遊戲、合法移動、BFS 距離、隨機示範提示與原始事件。
- Firebase Web SDK 匿名登入，本機與雲端設定、登入狀態、IndexedDB 分別隔離。
- IndexedDB 原始事件與 pending/sent/rejected 狀態；先保存、再分批傳送、逐筆確認、離線重試。
- Cloud Functions callable `uploadEvents`，驗證登入、欄位、基本移動與時間一致性、隨機機率和 arm 對應、玩家與 session 歸屬。
- 原子交易新增事件，重送確認、事件 ID 衝突檢查，Firestore 客戶端完全禁止讀寫。
- 網頁本機匯出與管理者全資料庫 JSONL 匯出。

啟動、測試與部署見 [README](../README.md) 與 [backend-setup](backend-setup.md)。

## 身分生命週期

`player_id` 仍是 UUID 研究代碼，**不是 Firebase UID**。Firebase 匿名 UID 是同一瀏覽器的上傳者；一個 UID 可以擁有多位先後使用這台裝置的玩家。

- 重新整理：沿用 player_id 與 Firebase UID，建立新 session_id；attempt_no 在新 session 重新計數。
- 換玩家：先記錄原 session_end，再產生新 player_id/session_id；**不登出或更換 Firebase UID**。
- 後端在首次成功提交時，將 player_id 與 session_id 原子綁定呼叫者 UID；之後其他 UID 無法占用或提交。
- 已保存的佇列紀錄綁定原 UID，不會因換人重新標記。初次離線產生、尚未登入的事件，在首次成功匿名登入時綁定本機上傳者。
- 若清除 Firebase 登入資料導致 UID 更換，程式阻止舊佇列改綁；需匯出供管理者處理。不要透過清除瀏覽器資料來修復待傳送事件。
- 玩家 UUID 採首次提交取得歸屬，無法恢復其他裝置的研究身分；此版本不提供跨裝置接續。

## 上傳介面

區域 `asia-east1`，callable 名稱 `uploadEvents`。透過 Firebase `httpsCallable` 呼叫，SDK 附帶匿名登入 token。

```ts
type UploadInput = { events: EventRecord[] }
type UploadResult = {
  acceptedEventIds: string[]
  rejected: { eventId: string; retryable: boolean; code: string }[]
}
```

- 每批 1～100 筆、最多 256 KiB；每筆最多 16 KiB。
- 只接受列在 `functions/src/events.ts` 的欄位；不接受任意額外個資欄位。
- 遊戲／提示／時間相關的檢查為逐事件驗證，**尚未跨事件重建整局或證明 seq 無缺漏**；分析端仍需做資料品質檢查。
- 無登入回傳 callable `unauthenticated`；空批次、過大批次、同批重複 ID 回傳 `invalid-argument`。
- `invalid-event`：格式、欄位或基本一致性不符。
- `owner-mismatch`：player/session 不屬於目前 UID，或同 session 宣稱不同 player。
- `event-conflict`：相同 session_id/seq 的內容不同。
- `event-id-conflict`：同一 event_id 出現在另一文件。
- 上述逐筆拒絕皆為永久拒絕；前端保留 rejected 紀錄並通知管理者，不無限重送。
- 未回覆的事件、暫時失敗或回應遺失仍為 pending，會以原始內容重送。

## Firestore 資料結構

```text
players/{player_id}          → owner_uid, created_at
sessions/{session_id}        → owner_uid, player_id, created_at
events/{session_id}_{seq}    → event, owner_uid, payload_hash, received_at
eventIds/{event_id}          → owner_uid, document_id
```

原始事件放在 `event`，伺服器時間與可信 UID 另存 metadata，不修改原始事件。`payload_hash` 使用排序後 JSON 的 SHA-256，與前端 config_hash 用途不同。

交易先讀取歸屬、事件與 event_id 索引，再新增缺少文件。相同 ID／相同內容回覆 accepted；相同 ID／不同內容不覆寫。交易碰到並發會由 Firestore 重試。

**費用估算注意：新事件通常至少兩次文件寫入**（事件＋event_id 索引），另有玩家/session 首次建立及驗證讀取。重送既有事件主要產生讀取；分批不會把多份文件算成一次寫入。

Web 客戶端規則全部 `false`；Admin SDK 在 Functions 內透過服務身分存取，因此驗證實作於 API，不依賴 Security Rules 保護伺服器 SDK。前端不持有管理者私鑰。

## 事件欄位

完整且可執行的規格為 `functions/src/events.ts`，以下為摘要。

| 類型 | 主要內容 |
|---|---|
| 共通 | event_id、player_id、session_id、game_id/null、seq、t_client、t_mono_ms、app_version、config_hash、is_pilot、is_practice |
| session_start | mode、config 快照、identity_source、identity_persistent、device_type、input_type；consent 保留欄位但本版未取得正式同意 |
| game_start | n_disks、attempt_no、start_state、mode、optimal_total；game_order_index 保留欄位但尚無正式局序 |
| move | 盤子／柱子、合法性、move_idx、前後盤面與距離、optimal/reverse/visit_count、提示可見性、操作與停頓時間 |
| decision_point | dp_id、move_idx、trigger_reasons、state/dist、pause_ms、moves_since_progress、probs、arm、rng_draw、is_demo |
| hint_requested/shown/dismissed | dp_id、提示類型／文字／參數、消失原因、is_demo |
| visibility | hidden/visible |
| game_end | solved/abandoned/timeout、合法步數、不合法次數、求助次數、active_duration_ms、可選 reason |
| session_end | player_changed，目前只於換玩家記錄 |

狀態字串由小盤到大盤，例如 `0,1,2`，0=A、1=B、2=C。不合法移動前後狀態相同、move_idx=null。時間差使用同 session 的單調時鐘；10 分鐘逾時目前包含背景時間，停頓與 active_duration 扣除背景。

## 正式收集前仍需完成

1. 正式同意、固定盤數順序與 game_order_index、練習與正式資料分流；需同步修改前端與後端 schema，不能只改 is_pilot。
2. 教師審核提示與完整子目標算法；目前 subgoal 仍是單步最佳移動示範。
3. JS/Python 共用的距離與 optimal_moves JSON。
4. 重新整理、崩潰、關頁造成的未完成局與 session 結束；不能假定沒有 game_end 就代表 abandoned，也不能承諾瀏覽器關閉時一定可寫入。
5. 確認局數、label 係數與不足 5 步的窗口處理。label 離線計算，原始事件不修改。
6. 真人／平板全流程測試、儲存額滿與大型資料量測試、雲端費用和存取管理驗收。
7. 正式公開部署前配置 App Check／入口流量與濫用控制；目前 API 只要求匿名登入，maxInstances 不是總費用上限。
