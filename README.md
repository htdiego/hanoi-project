# 河內塔資料蒐集系統

分支 `collect-system`，版本 `1.0.0-collect-pilot`。依 [原始蒐集規格](https://claude.ai/artifact/7y3oWFBxa3dMAPNDyF7Nsr) 實作，只保留遊戲、隨機提示、匿名事件紀錄與匯出；不含模型、policy、機器人、復原按鈕及用量報告。

遊玩網站：https://hanoi-collect.web.app/

目前發佈組員試玩：`mode=collect`、`is_pilot=true`、`is_practice=false`。教師審核提示與正式同意文字尚未提供，不能將此版本資料當成正式受試資料。規格的回顧提示保留固定一句，依這局最後一次合法移動填入；不會改成最佳下一步。

## 本機執行

Node.js 24.12+、Java 21+，先執行 `npm ci`。兩個終端分別：

```powershell
npm run emulators
```

```powershell
npm run dev
```

開啟 Vite 顯示的網址（通常 http://localhost:5173），資料管理頁 http://127.0.0.1:4000 。網頁應顯示「本機測試環境」。關閉 Emulator 時 Ctrl+C，等待資料匯出完畢。

## 玩家流程

取得匿名代碼 → 勾選組員試玩同意 → 第 1 局 3 盤 → 第 2 局 4 盤 → 自動記錄 session_end → 等待待傳送歸零 → 換下一位玩家。重新開始同一局會增加 attempt_no，game_order_index 不變。可主動結束，也有每局 600 秒上限。盤數序列在 src/config.ts 設定，修改參數時須同步規則 snapshot 並換版本。引擎、距離表與子目標支援 3、4、5 盤；預設流程依規格為 [3,4]。

自動決策四種 arm 各 25%；主動求助從三種提示各 1/3。最早完成 2 次合法移動後才有決策，決策間隔至少 5 步且 15 秒。事件先保存在 IndexedDB，約 2 秒沒有新事件時送出，失敗自動重試，僅伺服器確認才算送達。請同一玩家只開一個遊戲分頁。

分頁突然關閉或重新整理時，下一次開啟會以本機事件補記 page_interrupted；未完成局為 abandoned。中斷局的 active_duration_ms 只算最後可觀測時間並標記 duration_is_estimated=true，不假裝知道實際關頁時刻。如果裝置不再回來或清除儲存，無法保證補出結尾。

## 部署 Firebase Spark

專案固定 hanoi-collect，使用 Anonymous Auth、Firestore Standard、傳統靜態 Hosting，不需要 Functions 或 Blaze。

```powershell
Copy-Item .env.cloud.example .env.cloud.local
npx firebase login
npm run deploy:spark
```

已有 .env.cloud.local 時不用再次複製。Authentication 必須啟用 Anonymous。deploy:spark 自動 build:cloud，發布 Hosting、Rules、Indexes。環境錯誤會阻止雲端建置。部署與驗收見 [backend-setup.md](docs/backend-setup.md)。

## 匯出與共用 Solver

「匯出 JSONL」匯出這個瀏覽器的紀錄，包含待傳與遭拒資料。管理者整庫匯出：

```powershell
npm run export:events
npm run export:events -- --cloud --confirm-cloud --kind pilot
```

雲端匯出需管理者 ADC；玩家不能讀取資料。可選 --kind pilot|formal|all，輸出在 exports/。正式事件目前不開放寫入，避免誤收。

src/solver-table.json 是網頁與 Python 共用的 351 狀態距離／optimal_moves 表。重新產生：`npm run build:solver`。Python 可用標準 json.load 讀取，`python analysis/check_solver.py` 以獨立 BFS 驗證。label 留待離線分析，不在遊戲內計算。

## 驗證

```powershell
npm test
npm run lint
npm run build
npm run build:cloud
npm run test:emulator
```

整合測試只用獨立 demo-hanoi-spark-tests 的 9199/8180 埠，不會清除一般試玩資料。規格對照與已知差異見 [requirements.md](docs/requirements.md)，資料結構見 [backend-handoff.md](docs/backend-handoff.md)。

已成功部署與雲端驗收，見 [部署紀錄](docs/deployment.md)。
