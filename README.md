# 河內塔資料收集系統

React + TypeScript + Vite 前端，搭配 Firebase Anonymous Auth、Cloud Functions 與 Cloud Firestore Standard。

目前為 **0.12.0-pilot 試玩串接版**。提示仍是示範，事件固定 `is_pilot=true`、`is_practice=true`、`mode=prototype`，不可混入正式研究資料。後端也會拒絕冒充正式資料的事件。

## 本機啟動

準備 Node.js **24.12 以上**（含 npm）與 Java **21 以上**。可先用 `node -v`、`npm -v`、`java -version` 檢查。npm 若找不到，需安裝包含 npm 的 Node.js 並重開終端。

在專案根目錄執行一次：

```powershell
npm ci
```

開兩個終端，兩個都位於此專案根目錄。

終端一啟動後端：

```powershell
npm run emulators
```

首次會下載 Firebase 官方 Emulator。確認出現 `Loaded functions definitions from source: uploadEvents` 與 `functions[asia-east1-uploadEvents]` 初始化成功訊息，再在終端二啟動網頁；只有 `All emulators ready` 不代表每個函式都載入成功。

```powershell
npm run dev
```

- 遊戲：開啟終端顯示的 Vite 網址，通常為 http://localhost:5173 。
- 本機管理畫面：http://127.0.0.1:4000 ，可以查看 Auth 帳號與 Firestore 文件。
- 遊戲頁下方會顯示「本機測試環境」、已送達／待傳送筆數。
- 玩一局後約 2 秒沒有新事件便會傳送；可按「重新傳送」。
- 停止時按 Ctrl+C，等待 Emulator 匯出完成，再關閉終端。下次會載入 `.firebase/emulator-data`，保留本機帳號與資料。

**預設只連接 `demo-hanoi-collect` 本機模擬專案**，不需 Firebase 登入、Blaze 或管理者私鑰，也不會寫入真實 `hanoi-collect`。只啟動 Vite、未啟動後端時仍可試玩，事件保留在此瀏覽器的 IndexedDB，顯示待傳送。

`npm run emulators` 會先編譯 Functions；修改 `functions/src` 後執行 `npm run build:functions`，模擬器會重新載入編譯結果。

若遇到 `Cannot determine backend specification. Timeout after 10000`，表示 Functions 定義載入逾時。啟動腳本已將辨識等待時間設為 60 秒，且資料庫模組延後到第一個已登入的上傳請求才載入。更新後先 Ctrl+C 停止舊服務，等待正常匯出結束，再重跑 `npm run emulators`，不需要重建 Firebase 專案。已有 `FUNCTIONS_DISCOVERY_TIMEOUT` 環境變數時會保留該值。

## 測試與匯出

```powershell
npm test
npm run lint
npm run build
npm run build:functions
npm run test:emulator
```

`test:emulator` 會自行啟動隔離的 Auth／Functions／Firestore，不載入既有資料；請先關閉正在執行的 Emulator，避免連接埠衝突。

網頁的「匯出 JSONL」匯出此瀏覽器的原始事件。管理者匯出整個本機資料庫（需保持 Emulator 開啟）：

```powershell
npm run export:events
```

結果放在 `exports/`，一行一個原始事件，可由 Python 讀取。支援 `--kind pilot|formal|all`，預設只匯出 pilot。

## 雲端部署

請依照 [後端設定說明](docs/backend-setup.md)。雲端設定範例在 `.env.cloud.example`；使用雲端必須明確建立 `.env.cloud.local` 並執行 `npm run dev:cloud` 或 `npm run build:cloud`。本次實作沒有部署或變更雲端專案。

## 事件保存與研究限制

- 事件先寫入 IndexedDB，收到伺服器逐筆確認後才標記已送達；斷線／回應遺失會重送，永久拒絕則保留並顯示錯誤。
- 同一事件重送沿用原始 UUID、session、seq、時間與內容，後端確認既有資料且不覆寫。
- 舊版 localStorage 紀錄保留供匯出，因沒有可信的上傳者綁定，不會自動補送。
- Firebase UID 代表這個瀏覽器的上傳身分；`player_id` 代表研究參與者。換人只換 `player_id/session_id`，舊佇列保留原玩家與 UID。
- 若匿名登入狀態被清除而 UID 更換，舊佇列會停止上傳並顯示錯誤；應先匯出交由管理者處理。
- 正式同意流程、固定局序、完整子目標算法、共用 Solver JSON，以及重新整理／關頁造成的未完成局處理，仍需完成後才能正式收集。

事件欄位、歸屬與重送介面見 [前後端交接](docs/backend-handoff.md)。
