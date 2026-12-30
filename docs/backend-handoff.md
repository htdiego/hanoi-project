# Spark 版前後端交接

適用版本 1.7.0-collect（正式蒐集）。原 Spark／用量測試版本在 codex/spark-firestore。只發布資料蒐集與匯出功能；不含用量報告。

## 上傳與確認

前端 `src/firebase.ts` 建立 Auth 與 Firestore SDK；`src/firestoreUpload.ts` 在匿名登入後提交寫入；所有授權以 `firestore.rules` 為準，前端驗證不是安全邊界。

每次佇列最多取 20 筆，先以獨立 writeBatch 登記玩家/session 並等伺服器確認，再將每一筆事件與 event_id 索引以原子 writeBatch 提交：

```text
players/{player_id}          → owner_uid（每頁首次成功登記後快取）
sessions/{session_id}        → owner_uid, player_id（同上）
events/{session_id}_{seq}    → event, owner_uid
eventIds/{event_id}          → owner_uid, document_id
```

每個事件與其 event_id 索引必須同時存在，Rules 用 getAfter 確認關聯；同一 session_id/seq 與 event_id 都不能改綁。逐事件提交避免一筆錯誤拖累整批，也避免跨文件規則查核超限。每事件一般 2 次寫入，頁面首次登記另有 metadata 寫入。相同內容的重送仍可能消耗寫入額度，與舊 API 的讀取後確認不同。

網頁只在 SDK commit 收到伺服器確認後標記 sent；本機快取不算確認。SDK 斷線時可能延後完成寫入，程式會逾時保留 pending，並共用尚未完成的 promise，避免離線時不斷累積相同請求。連線恢復、頁面重開或回應遺失時都使用原始事件重送。

逐筆回覆仍採：

```ts
type UploadResult = {
  acceptedEventIds: string[]
  rejected: { eventId: string; retryable: boolean; code: string }[]
}
```

`permission-denied`、`invalid-argument` 及前端 `invalid-event` 屬永久拒絕，保留 rejected；網頁顯示錯誤，修正規則後由使用者按「重試遭拒事件」。斷線、逾時、額度不足等保留 pending 並重試。因不允許讀取，permission-denied 無法精確區分歸屬衝突、內容衝突或尚未部署規則，需管理者檢查。

## 與原始規格的明確差異

原規格禁止所有 update 操作。本版允許 update **僅限 request.resource.data 與 resource.data 完全相同，且登入 UID 為文件擁有者**。這是為了在禁止讀取的前提下確認重送；不能修改任何已存內容，也不允許 delete。此差異已在本分支記錄，需在團隊驗收時一併確認。

Spark 新事件只有原始 event 與規則驗證的 owner_uid，不產生 API 的 SHA-256 payload_hash 或 received_at。原始 t_client/t_mono_ms 維持前端資料，不能當成伺服器可信時間。既有 API 文件的 payload_hash、received_at、created_at 會透過精確欄位合併保留，不在重送時覆寫。

事件 map 使用 mergeFields 整體替換，不能用逐欄深層 merge：否則移除可選欄位的衝突可能被隱藏成相同內容。metadata 則僅合併歸屬欄位，保留既有額外伺服器欄位。

## 身分

Firebase UID 為瀏覽器的上傳者，一個 UID 可綁定多個先後使用此裝置的 player_id。player_id 為 UUID，不是登入 UID。首次提交取得歸屬，其後其他 UID 不能改綁。

換玩家只建立新 player_id/session_id，UID 不變，所以離線換人時舊事件仍可按原歸屬補送。重新整理沿用 player_id 與 UID，但建立新 session_id。清除登入狀態造成 UID 更換時，舊 IndexedDB 會阻止改綁；需先匯出交管理者處理。

本機／雲端的 app、UID 與資料庫互相隔離。本分支沿用舊版 v2 佇列名稱，讓同一環境的既有 pending 事件繼續補送；已 sent 的事件不自動重送。舊 localStorage 未綁定紀錄仍只匯出，不自動上傳。

## 格式與驗證

`src/eventSchema.ts` 是前端完整 schema，事件種類與基本欄位沿用舊版。所有新事件固定 is_practice=false、mode=collect；is_pilot 由 src/study.json 決定（正式蒐集為 false，試玩為 true），Rules 兩者都接受。舊 prototype/practice 事件仍可按原內容補送，不改寫既有紀錄。session_start 強制同意、同意版本、裝置與輸入方式，game_start 強制 game_order_index。

Rules 獨立檢查：匿名登入、owner_uid、UUID、文件 ID、玩家/session 歸屬、event_id 唯一性、必填與允許欄位、型別、盤數與初始盤面、不合法／合法移動和盤面一致性、操作時間一致性、提示參數（移動或 k/peg 子目標）、固定分配機率及 rng_draw 對應 arm。不接受額外任意個資欄位或任意巢狀 config。

session_start 的 config 必須等於本版 `src/config.ts` 的設定，避免高成本逐欄檢查超過 Rules 運算上限，也固定收集參數。修改參數時須同步更新 Rules 的 snapshot、版本與測試，再部署。

Rules 是有上限的規則語言：未重算每個 dist 的 BFS 正確性，未重建跨事件整局、seq 缺漏、冷卻與 decision/hint 跨事件對應，UTC 字串也未做完整日曆日期驗證。前端 schema 與離線 Python 資料品質檢查仍需保留；API 舊版也未驗證所有跨事件流程。玩家是否真實操作或真實同意，不能只靠客戶端事件證明。

## 正式蒐集

已實作同意說明與版本、固定 [5,6,7] 局序／game_order_index、完整規格子目標、共用 solver JSON，以及中斷補記。正式資料於 2026-11-27 至 2026-12-04 蒐集。試玩紀錄以 is_pilot=true 區分，不得混成正式訓練資料。label 依規格離線計算，不加入網頁。
