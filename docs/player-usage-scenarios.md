# 玩家用量測試

## 啟動

專案根目錄兩個終端分別 `npm run emulators`、`npm run dev`。只開一般 dev，頁面應寫「本機測試環境」；這輪不要用 dev:cloud。開啟 Vite 顯示網址與本機管理頁 http://127.0.0.1:4000 。

新版本已加入「匯出用量報告」。統計只存於此瀏覽器，不額外寫入 Firestore，也不新增任何遊戲事件。開始量測前先按「換下一位玩家」，記下新代碼及情境名稱；同一情境完成前不要再次換人。

量測期間只使用一個遊戲分頁；多分頁同時寫入本機統計可能互相覆蓋。其他瀏覽器或裝置的寫入也不會合併到這份本機報告。

每個情境結束：先完成或主動結束最後一局，再按「換下一位玩家」記錄 session_end；等待「待傳送 0」、沒有傳送中，再按「匯出用量報告」及「匯出 JSONL」。報告會包含此瀏覽器的所有玩家，以剛才記下的 playerId 篩選；不要把累積總數當成單位玩家用量。

若是之前已玩過的玩家，觀測寫入可能缺少工具安裝之前的部分。請用新的玩家代碼量測。不要為了清除數字而刪除既有 Firebase、IndexedDB 或登入資料。

## 情境 A：快速完成一局 3 盤

- 新玩家，選 3 盤，開始後每個合法移動約 1 秒，不按提示，不重新整理，不切換分頁。
- 依序：A→C、A→B、C→B、A→C、B→A、B→C、A→C。
- 完成後換下一位玩家，等候送達再匯出。
- 正常為 11 筆事件：session_start 1、game_start 1、move 7、game_end 1、session_end 1。
- 無重送、無重新整理時：事件與 event_id 索引 22 次，加玩家/session 登記 2 次，共 **24 次 SDK 已確認文件寫入**。若還沒換人，少 session_end 一筆，則為 22 次寫入。
- 若遊玩期間切去看管理頁，會多出 visibility；停頓超過 10 秒也可能觸發提示，必須看實際事件判斷差異。

## 情境 B：同一玩家連續完成 3 盤、4 盤

- 同一 playerId，不重新整理，兩局之間只按回到開始，再選 4 盤；結束第二局才換玩家。
- 第一局照情境 A。第二局每步約 1 秒，第 8 步後停 1 秒，讓 periodic 決策點有機會被偵測。其餘每次停頓少於 10 秒，不按主動提示、不切分頁。
- 4 盤的 15 步：A→B、A→C、B→C、A→B、C→A、C→B、A→B、A→C、B→C、B→A、C→A、B→C、A→B、A→C、B→C。
- 沒有提示事件時基本事件數 28；預期第 8 步觸發一次自動決策。
- 抽到 none：多 decision_point 1 筆，總計 29 筆、**60 次寫入**。
- 抽到其他提示：多 decision_point/hint_shown/hint_dismissed 3 筆，總計 31 筆、**64 次寫入**。
- 提示隨機類型維持原設定，不為了量測改抽籤機率。如果時序、停頓不同，實際事件數可能更多，使用報告的 eventTypes 說明原因。

## 情境 C：容易卡關的 5 盤玩家

- 新玩家，玩 3～5 分鐘，目標 40～60 次合法操作與 5～10 次不合法嘗試。
- 刻意加入來回移動與重複盤面；在不同時間各停頓約 12 秒；在按鈕可用時求助 1～2 次。冷卻限制照常，不強迫湊提示次數。
- 可以完成，也可以按「結束這局」；最後換玩家、待送歸零後匯出。
- 此情境不指定事件總數，因自動觸發、none、主動求助與時間都會變動。紀錄實際 moves、illegal、decision_point、hint_requested、visibility、game_end 與已確認寫入。
- 用來估計較高用量，至少與順利玩家分開報告。

## 情境 D：斷線、補送與重新整理

- 新玩家，先開始並走幾步，等待送達，確保登入與玩家登記成功。
- 保持遊戲分頁載入，以瀏覽器開發工具 Network Offline 模擬斷線（切換分頁造成的 visibility 也照實記錄）。離線再走 5～10 步。
- 離線時應有 pending，已確認寫入不會因只在本機排隊就增加；恢復 Online，等候補送。
- 結束這局，待送歸零後重新整理，再玩一局短局並結束，最後換玩家匯出。
- 重新整理後 playerId 沿用、sessionId 更新，會重新登記 player/session。若發生同內容重送，文件數可不增加，但 confirmedDocumentWrites 仍增加。
- 單純按「重新傳送」且沒有 pending，不會重新送出已 sent 的紀錄；不能拿這個動作當作實際重送測試。

## 報告欄位

| 欄位 | 意義 |
|---|---|
| playerId | 找到這次情境的玩家 |
| observedWrites.confirmedDocumentWrites | 量測期間此瀏覽器觀察到 SDK commit 成功的文件寫入，含不改變內容的重送 |
| observedWrites.attemptedDocumentWrites | 已開始的 SDK 文件寫入數，可能尚未完成或遭拒，不等同已計費寫入 |
| observedWrites.failedDocumentWrites | SDK 最後回覆失敗的文件操作數，不等同 Rules 讀取或實際帳單 |
| minimumWritesRepresentedBySentData | 依目前本機 sent 事件推算的最低資料文件數，不包含重送或重複登記 |
| sentEvents/pendingEvents/rejectedEvents | 送達／待送／遭拒的原始事件數 |
| eventTypes | 按事件種類統計，說明提示、切分頁為何增加用量 |
| rawEventJsonBytes | 此玩家全部原始事件的 JSONL UTF-8 大小，包含未送達，不是 Firestore 儲存用量 |
| estimatedStoredDocumentBytesExcludingIndexes | 依本機 sent 紀錄重建新 Spark 文件的大小估算，包含 events、eventIds、player/session 文件，排除索引 |

## 量測限制與預算

文件估算依 Firebase 公開的字串、數字、欄位名、map、文件名稱與文件額外空間計算，見 [官方文件大小規則](https://firebase.google.com/docs/firestore/storage-size)。它不是 JSON 檔案大小，也不是 Emulator 資料夾或雲端帳單大小。

索引、舊 API 額外 metadata、SDK 內部網路重試、Rules 讀取、Hosting 流量及 Auth 配額不在此報告中。若模擬器資料曾被清除，本機 sent 紀錄也無法證明伺服器目前仍有文件。雲端實際用量須查看 Firebase Usage；本機測試不扣雲端額度。

先各跑一遍 A/B/C/D；預算評估可將 A/B/C 各重複 3 次，D 另列為故障測試，不混成平均玩家。記錄情境、playerId、遊玩時間、事件數、已確認寫入、文件 KiB、pending/rejected。

每日可測人數先以 `floor(16000 / 每玩家寫入)` 粗估，保留 20% 的 20,000 次日寫入額度給重試與管理；這不是總服務容量保證，仍受讀取、儲存與流量限制。儲存則隨參與者累積，不會每天歸零；須另留索引空間，不能直接用 1 GiB 除文件估算值當成保證可收人數。
