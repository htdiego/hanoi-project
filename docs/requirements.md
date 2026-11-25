# 原始規格對照

來源：[河內塔資料收集系統規格](https://claude.ai/artifact/7y3oWFBxa3dMAPNDyF7Nsr)，2026-11-14 讀取。網站內容作為功能規格，不作為額外帳號、發訊或部署授權。

| 原始章節 | 本分支實作 |
|---|---|
| 3 遊戲 | 三柱、3～5 盤引擎、點選操作、非法操作紀錄；同意後按固定 [3,4,5] 流程；重開增加 attempt_no；完成／放棄／600 秒逾時 |
| 4 Solver | src/solver-table.json，351 個狀態的 dist 與 optimal_moves；JS 與 Python 共用；不顯示距離給玩家 |
| 5 決策點 | long_pause=5 秒（扣背景）、no_progress=3、periodic=5、requested；開局即可觸發，兩次之間不設冷卻，但同一個移動步數最多自動觸發一次（同一次停頓只觸發一次）；觀察窗口可能重疊，離線分析時處理；自動最多 8，主動最多 3 |
| 6 抽樣 | 自動四種各 25%；主動三種各 1/3；crypto 亂數、rng_draw、probs；沒有模型、policy 或依狀態挑 arm |
| 7 提示 | hints.json 固定句型；review 填這局最近 1 步；subgoal 依指定最大未歸位盤／輔助柱算法；planning 固定句；提示停留到玩家完成下一次合法移動才關閉（不再 6 秒自動消失；hint_display_s 保留但不使用） |
| 8 Log | UUID、session seq、單調時間、盤面、距離、反向／重複／非法操作、決策與提示；先本機保存再補送 |
| 9 Label | 留給離線分析；設定保留 a=b=0.5、窗口 5，不在遊戲實作 label |
| 10 測試 | 全狀態距離與子目標、亂數 10000 次、資料驗證、斷線補送、重送、歸屬保護；沒有機器人玩家 |
| 11 參數 | src/config.ts，collect、fixed、[3,4,5]，版本與 hash |
| 12 匯出／後端 | 瀏覽器 JSONL，管理者整庫 pilot/formal/all 匯出；Spark 靜態 Hosting、匿名 Auth、Firestore；玩家禁止讀取與變更內容 |

## 刻意保留的差異與待辦

- 未收到教師審核文字與正式同意書，hints.json 使用規格範例，study.json 是組員試玩說明；資料固定 is_pilot=true，不開放正式事件。這是部署試玩版，不能宣稱正式研究收集已驗收。
- 原規格要求禁止 update；為處理無讀取權限下的確認遺失，Rules 只允許擁有者提交「整份內容完全相同」的 no-op update，任何欄位變更與刪除均拒絕。原本的 Spark 分支也採此方式。
- events/{session_id}_{seq} 每事件一份；players、sessions、eventIds 為歸屬與唯一性保護，並非額外遊戲事件。每事件一般 2 次文件寫入，另有登記成本；未移除這些必要驗證設施。
- 強制關頁不保證觸發任何事件。下一次開啟補記 page_interrupted；duration_is_estimated=true 只代表最後可觀測的活動時間。若沒有回來，離線分析應把沒有結尾的局視為截尾，不假造結束時刻。
- 現在不提供可選的不收資料練習局（規格允許不做）。局序固定為 [3,4,5] 三局（2026-11-25 起納入 5 盤，已同步設定與 Rules snapshot；每位玩家局數仍待幼教系確認）。
- 平板觸控的實機驗收、教師審核、正式同意與資料管理者指定仍由團隊完成。
- 本分支移除用量統計與自由選關；原版本保存在 codex/spark-firestore（f837f44）。不刪除既有雲端或本機事件。
