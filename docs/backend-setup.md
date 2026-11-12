# Firebase 後端設定與部署

## 現在可以本機測試

需要 Node.js 24.12+、npm、Java 21+。根目錄執行 `npm ci` 後，兩個終端分別執行 `npm run emulators` 和 `npm run dev`。

預設專案為 `demo-hanoi-collect`，不使用真實帳單或雲端資料。Auth 9099、Functions 5001、Firestore 8080、管理介面 4000；所有服務只綁定本機 127.0.0.1。

啟動成功必須同時看到 `Loaded functions definitions from source: uploadEvents` 與 `functions[asia-east1-uploadEvents]` 的 initialized 訊息。`All emulators ready` 仍可能伴隨 Functions 載入失敗；此時網頁事件會留在待傳送。

`scripts/firebase.mjs` 沿用官方 CLI，預設 `FUNCTIONS_DISCOVERY_TIMEOUT=60` 秒，避免較慢的 Windows 冷啟動超過原本 10 秒。Firestore 與事件驗證模組在第一個已登入的上傳請求才載入。修改啟動設定後需 Ctrl+C 停止並重新執行 `npm run emulators`，不需重新安裝套件或清空資料。若自行指定 discovery timeout，啟動腳本會保留指定值。

第一次沒有 `.firebase/emulator-data` 會從空資料開始；正常 Ctrl+C 停止時會保存，下次啟動載入。強制關閉可能無法保存，瀏覽器仍會保留已保存的原始事件。瀏覽器一旦收到成功確認就不會自動重送 sent 事件，因此 Emulator 的資料需要正常匯出保存；本機事件也可透過網頁 JSONL 匯出備份。

## 雲端試玩部署前的 Console 設定

已取得 `hanoi-collect` Web 設定；請確認：

1. Cloud Firestore Standard 的 `(default)` 資料庫已建立，地區由 Console 確認（建議 asia-east1）。
2. Authentication → 登入方式 → Anonymous 已啟用。
3. Blaze 已啟用且有管理者負責帳單與用量；設定預算警示。警示不等於自動停止所有服務。
4. 確認資料保管者與專案成員權限；開發者使用各自帳號，不共享服務帳戶私鑰。

## 部署指令（本次尚未執行）

在根目錄先通過測試：

```powershell
npm test
npm run lint
npm run build
npm run test:emulator
```

確認專案與費用後，登入並明確指定真實專案部署：

```powershell
npx firebase login
npx firebase deploy --project hanoi-collect --only functions,firestore:rules,firestore:indexes
```

部署會建立 asia-east1 的第二代 callable Function，雲端 runtime 為 Node.js 22；本機開發使用 Node.js 24 以支援目前的前端套件。`minInstances=0`、`maxInstances=2`，不是保證免費的設定。

使用雲端前端：

```powershell
Copy-Item .env.cloud.example .env.cloud.local
npm run dev:cloud
```

發佈前端時使用 `npm run build:cloud`，將 `dist/` 放到團隊選定的靜態網站託管。此專案尚未配置 Hosting 部署。前端環境變數會在建置時寫入 bundle，改設定需重新建置。

`.env.example` 是本機設定範例，通常不需建立任何 .env 檔就能啟動。本機與雲端有不同的 Firebase app 名稱、登入狀態與 IndexedDB，不會自動將本機測試資料轉送雲端。`.env*.local` 被 Git 忽略；Web config 是前端設定，不是管理者憑證。

## 驗收本機上傳

1. 開遊戲，確認紀錄區寫「本機測試環境」。
2. 玩幾步，等紀錄區的待傳送歸零。
3. 在 Emulator UI 的 Firestore 查看 `events` 文件，檢查 `event` 原始內容。
4. 停止後端，繼續玩幾步；應顯示待傳送／重試訊息，仍可操作。
5. 正常恢復同一組 Emulator 資料，按「重新傳送」；事件數應一致。
6. 重新整理、換玩家後重測；舊事件保留原 player_id/session_id。
7. 按「匯出 JSONL」；檢查沒有遺漏 seq 或誤混 pilot／正式資料。

`npm run test:emulator` 自動覆蓋匿名驗證、首次寫入、回應遺失重送、並發、內容衝突、玩家與 session 冒用、event_id 重用、部分拒絕、none 決策點、離線換人補送、批次上限及 Web 讀寫權限封鎖。

## 管理者匯出

本機資料庫保持啟動後：

```powershell
npm run export:events
```

真實雲端需使用具備 Firestore 讀取權限的管理者 ADC（例如先由管理者設定 Application Default Credentials），明確指定：

```powershell
npm run export:events -- --cloud --confirm-cloud --kind pilot --out exports/pilot.jsonl
```

預設 pilot；`--kind formal` 只包含 is_pilot=false 且 is_practice=false 的事件，`--kind all` 匯出所有類別。檔案不能覆寫，分頁讀取資料，不需讓玩家取得讀取權限。匯出的是真正原始事件，不包含伺服器 metadata；若需稽核，管理者另查資料庫。

Python 範例：

```python
import json
with open("exports/pilot.jsonl", encoding="utf-8") as f:
    events = [json.loads(line) for line in f if line.strip()]
```

新事件另建立 event_id 唯一性索引，因此通常至少兩次文件寫入／事件，加上交易讀取與玩家/session 建立；請以實際 Usage 估算，不能只用事件數當作文件寫入數。

## 仍是試玩版

本次沒有啟用正式資料收集：同意流程、正式局序、完整子目標、共用 Solver JSON、未完成局恢復等仍待團隊完成。後端不接受 formal/collect 事件，以免尚未驗收的紀錄混入訓練資料。

## 相依套件檢查

本次已更新 Firebase 後端 SDK，並將 gRPC 相依版本限制在已修補的 1.14.7 以上。最後一次 `npm audit` 為 0 個 high/critical、22 個 moderate 警示，集中於 CLI／lint 等工具的傳遞相依套件；請持續追蹤上游更新。未使用 `audit fix --force` 跨主要版本降級既有工具。這與功能測試、型別檢查是否通過是不同檢查。
