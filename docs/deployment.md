# Firebase 部署紀錄

- 日期：2026-11-14（Asia/Taipei）。
- 網站：https://hanoi-collect.web.app
- 專案：hanoi-collect，分支 collect-system，程式提交 154cc3d。
- 版本：1.0.0-collect-pilot。
- 執行 npm run deploy:spark，Hosting、Firestore Rules、Indexes 全部成功，沒有部署 Functions 或變更方案。
- 匿名登入與真實 Firestore 寫入已由網站驗收：7 筆事件已送達，pending=0，沒有遭拒；包含 session_start、兩局 game_start/game_end、一次 move、completed 的 session_end。
- 驗收 player_id：787e2102-664c-4dd0-bee5-fa21a76719e8，全部 is_pilot=true、is_practice=false，留存作為部署測試資料。
- 本機 UI 完整玩完 3 盤及 4 盤的 31 筆事件已驗證 schema、連續 seq、game_order_index 與收尾；14 個單元測試、18 個 Emulator 整合測試、lint、build/build:cloud 通過；Python 獨立 BFS 驗證 351 個距離／optimal_moves。
- 平板實機、教師審核文字及正式同意尚待團隊完成。此網址目前提供組員試玩。

## 之後更新網站

在專案根目錄切到 collect-system，執行 npm run deploy:spark。CLI 會先 build:cloud，再部署網站／規則／索引；遇到登入過期才執行 npx firebase login --reauth。部署後在網站確認「雲端試玩環境」、開始後事件能送達，再分享給組員。

## 查看資料

開啟 https://console.firebase.google.com/project/hanoi-collect/firestore ，events 集合的文件內 event 是原始紀錄。文件 ID 是 session_id_seq；順序請依 session_id 與數值 seq 排序。管理者可依 backend-setup.md 用 ADC 匯出全庫，玩家網頁沒有讀取權限。
