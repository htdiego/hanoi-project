# 河內塔資料收集系統（Spark）

React + TypeScript + Vite，使用 Firebase Anonymous Auth、Firestore Standard 與靜態 Hosting。**不需要 Cloud Functions 或 Blaze**。原 Functions 版本保留於 `backend` 分支。

目前是 **0.13.1-spark-pilot**。事件固定 `is_pilot=true`、`is_practice=true`、`mode=prototype`；仍是組員試玩與串接驗證版，尚非正式研究收集。

## 本機啟動

準備 Node.js 24.12+（含 npm）、Java 21+。專案根目錄執行：

```powershell
npm ci
```

兩個終端分別執行：

```powershell
npm run emulators
```

```powershell
npm run dev
```

遊戲網址依 Vite 終端顯示（通常 http://localhost:5173），本機管理介面 http://127.0.0.1:4000 。Spark 版只啟動 Auth 9099、Firestore 8080，不會有 Functions 5001。

預設只使用 `demo-hanoi-collect` 本機測試專案。網頁下方應顯示「本機測試環境」，開始後約 2 秒沒有新事件便會傳送。事件先保存 IndexedDB，收到 Firestore 的伺服器確認才顯示已送達。

停止時 Ctrl+C，等待 `.firebase/emulator-data` 匯出完成，下次會載入相同帳號與資料；不要直接強制關閉。若後端未啟動，仍可試玩並保留待傳送事件。Spark 與舊 Functions 版沿用同一個環境佇列名稱與 Firebase app 名稱，保留相同 UID／未送事件；不同環境（cloud/emulator）仍隔離。

## 連接真正的 Firebase Firestore

已在 `.env.cloud.example` 放入提供的 `hanoi-collect` Web config；本機 `.env.cloud.local` 已依範例建立且被 Git 忽略。其他組員下載專案後先執行：

```powershell
Copy-Item .env.cloud.example .env.cloud.local
```

確認 Console 已啟用 Anonymous 登入並部署本分支的 Firestore 規則，然後：

```powershell
npm run dev:cloud
```

此時應顯示「雲端試玩環境」，新資料寫入 Firebase Console → Firestore → `events`。不需啟動 Emulator。原本全封鎖的規則必須更新後才能直接寫入；如果規則尚未部署，事件會遭拒但保留，可在修正後按「重試遭拒事件」。

若要同時部署 Hosting 網址、規則與索引，先完成 Console 設定並登入：

```powershell
npx firebase login
npm run deploy:spark
```

部署目標固定 `hanoi-collect`，只部署 Hosting／Firestore。Hosting 發佈前自動執行 `build:cloud`；雲端設定缺漏會阻止建置，避免把指向 Emulator 的網頁發佈出去。**這次修改尚未執行真實雲端部署。**

## 檢查與測試

```powershell
npm test
npm run lint
npm run build
npm run build:cloud
npm run test:emulator
```

整合測試使用獨立 `demo-hanoi-spark-tests` 與 Auth 9199／Firestore 8180，不會覆蓋平常試玩的 Emulator 資料。

## 匯出

遊戲的「匯出 JSONL」包含此瀏覽器的原始事件（含未送達、遭拒與舊版本機紀錄）。管理者匯出已存入整個本機資料庫的事件：

```powershell
npm run export:events
```

需要保持 Emulator 開啟。真實雲端匯出使用管理者 ADC 與 Firestore 讀取權限：

```powershell
npm run export:events -- --cloud --confirm-cloud --kind pilot
```

不需要部署 Functions，也不會開放玩家讀取資料。輸出在 `exports/`，支援 `--kind pilot|formal|all`，預設 pilot。

## 研究與資料限制

- 重送只接受完全相同內容，實際修改與刪除事件皆被拒絕；玩家不能從 Firestore 讀取文件或列表。
- 新事件通常寫入事件＋event_id 索引共兩份文件；每次頁面首次登記玩家/session 另有寫入。重送同內容仍可能計入寫入用量。
- Firebase UID 代表這個瀏覽器的上傳者，player_id 代表參與者；換人不登出 UID，舊事件保留原身分。若清除登入狀態造成 UID 更換，佇列阻止改綁，需匯出處理。
- 舊 localStorage 事件只保留供匯出，不自動改綁後上傳。
- 正式同意、固定局序、完整子目標提示、JS/Python 共用距離表，以及關頁／重新整理造成的未完成局處理仍待完成。

安全規則、驗證邊界與資料結構見 [交接文件](docs/backend-handoff.md)，部署步驟見 [設定說明](docs/backend-setup.md)。

單一玩家的用量量測與固定遊玩步驟見 [玩家用量測試](docs/player-usage-scenarios.md)。網頁的「匯出用量報告」提供每位玩家已確認的 SDK 文件寫入次數與排除索引的文件大小估算；統計只存在本機，不額外寫入 Firestore。
