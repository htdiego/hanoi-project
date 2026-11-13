# Spark 部署與驗收

## Firebase Console

專案 `hanoi-collect` 使用 Spark、Firestore Standard 的 `(default)` 資料庫，啟用 Authentication → Anonymous。地區在 Console 確認，既有資料庫地區不會由此部署指令改動。

本分支使用 Web SDK 直接寫入，必須部署本分支的 `firestore.rules`；原本的全 false 規則會阻止所有上傳。Rules 允許匿名使用者提交自己擁有的合規事件及完全相同內容的重送，禁止讀取、實際修改及刪除。

## 先測本機

Node.js 24.12+、npm、Java 21+；根目錄 `npm ci`，兩個終端分別 `npm run emulators` 與 `npm run dev`。新版只啟動 Auth／Firestore。若舊版 Emulator 尚在執行，先 Ctrl+C 正常停止並等待匯出，再啟動新版。

```powershell
npm test
npm run lint
npm run build
npm run test:emulator
```

整合測試使用 `firebase.test.json`、`demo-hanoi-spark-tests`、9199/8180/9151/4401/4501 連接埠，與一般試玩隔離。

## 先部署規則並在本機前端連雲端

Web 設定已提供於 `.env.cloud.example`；其他開發者複製為 `.env.cloud.local`。此檔被 Git 忽略，前端只能放 Web 設定，不放管理者私鑰。

```powershell
npx firebase login
npx firebase deploy --project hanoi-collect --only firestore:rules,firestore:indexes
npm run dev:cloud
```

網頁應顯示「雲端試玩環境」。此時不用開 Emulator，資料位於真正 Firebase Console → Firestore → events。若原有 pending 事件歸屬同一 Firebase UID，可以繼續補送；若 UID 改變，會保留並提示匯出處理。

## 發佈給組員的 Hosting 網址

```powershell
npm run deploy:spark
```

指令固定專案 hanoi-collect，僅部署 Hosting、Firestore Rules/Indexes，不會部署 Cloud Functions。Hosting predeploy 自動執行 `build:cloud`，設定缺漏或指向 demo 專案時會阻止建置。使用傳統靜態 Firebase Hosting，無需 Firebase App Hosting 或 Blaze。

CLI 完成後輸出 Hosting URL，組員可直接用瀏覽器開啟，不需要 Node 或 Java。部署碼不是完成研究驗收，網頁與後端仍為 pilot。

## 雲端驗收

1. 確認頁面寫「雲端試玩環境」。開始後 session_start/game_start 送達。
2. 合法／不合法移動、提示（含 none）、visibility、結束遊戲都存在 events，原始內容在 event 欄位。
3. 斷網繼續操作仍為待傳送；重新連線並取得伺服器確認後歸零。
4. 再次傳送同一事件，文件數不增加、內容不變；相同 ID 改內容或換 UID 會遭拒。
5. 換玩家與重新整理保留舊事件身分。更新規則後若有 rejected，可明確按「重試遭拒事件」，不會自動無限重送永久錯誤。
6. 由管理者匯出 JSONL，再檢查 session seq、game_id、dp_id 與後續 5 步窗口。Firestore 列表文件順序不等同數值 seq 順序。

## 匯出與費用

網頁可匯出本機所有原始紀錄。管理者本機匯出 `npm run export:events`；雲端先準備具備 Firestore 讀取權限的 ADC，再執行：

```powershell
npm run export:events -- --cloud --confirm-cloud --kind pilot
```

這是本機 Admin SDK 工具，無需雲端 Functions；玩家仍沒有讀取權限。輸出可由 Python `json.loads` 逐行讀取，預設 pilot，可選 formal/all。

Spark 的 Firestore 免費額度為每天 20,000 文件寫入、50,000 讀取、1 GiB 儲存等；需以 Firebase 最新價格與實際 Usage 為準。新事件一般 2 次寫入，每頁首次登記另有玩家/session 寫入；無變更重送也可能計入寫入，Rules 的 get/getAfter 也可能計讀取。接近配額時應安排分日收集並保留待送佇列，不能假設每事件只算一次寫入。

## 正式收集

現階段只允許試玩事件；固定局序、子目標、共用 Solver 與中斷補記已實作。正式同意、教師審核提示及研究驗收項目見 [backend-handoff.md](backend-handoff.md)。
