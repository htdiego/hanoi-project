# 原始規格對照

來源：小組內部文件〈河內塔資料收集系統規格〉（2026-11-14 版）。本頁記錄規格與正式蒐集版本（1.7.0-collect）的對應。

| 原始章節 | 本分支實作 |
|---|---|
| 3 遊戲 | 三柱、3～7 盤引擎、點選操作、非法操作紀錄；同意後按固定 [5,6,7] 流程；重開增加 attempt_no；完成／放棄／600 秒逾時 |
| 4 Solver | src/solver-table.json，3～7 盤共 3,267 個狀態的 dist 與 optimal_moves；JS 與 Python 共用；不顯示距離給玩家 |
| 5 決策點 | 只有 long_pause（距上一次動作超過 3 秒，扣背景；拿起盤子時也計入）與 requested（按鈕）；no_progress 與 periodic 已停用（設定為 0）；開局即可觸發，不設冷卻；同一步數內，每再停頓滿 3 秒才可重新抽一次（直到抽到有內容的提示或走下一步）；觀察窗口可能重疊，離線分析時處理；自動最多 20；主動原為最多 3，2026-12-01 起取消上限（設為 99） |
| 6 抽樣 | 自動四種各 25%；主動三種各 1/3；crypto 亂數、rng_draw、probs；沒有模型、policy 或依狀態挑 arm |
| 7 提示 | hints.json 固定句型；review 填這局最近 1 步；subgoal 依指定最大未歸位盤／輔助柱算法；planning 固定句；提示停留到玩家完成下一次合法移動才關閉（不再 6 秒自動消失；hint_display_s 保留但不使用） |
| 8 Log | UUID、session seq、單調時間、盤面、距離、反向／重複／非法操作、決策與提示；先本機保存再補送 |
| 9 Label | 留給離線分析；設定保留 a=b=0.5、窗口 5，不在遊戲實作 label |
| 10 測試 | 全狀態距離與子目標、亂數 10000 次、資料驗證、斷線補送、重送、歸屬保護；沒有機器人玩家 |
| 11 參數 | src/config.ts，collect、fixed、[5,6,7]，版本與 hash |
| 12 匯出／後端 | 瀏覽器 JSONL，管理者整庫 pilot/formal/all 匯出；Spark 靜態 Hosting、匿名 Auth、Firestore；玩家禁止讀取與變更內容 |

## 刻意保留的差異與待辦

- 原規格要求禁止 update；為處理無讀取權限下的確認遺失，Rules 只允許擁有者提交「整份內容完全相同」的 no-op update，任何欄位變更與刪除均拒絕。原本的 Spark 分支也採此方式。
- events/{session_id}_{seq} 每事件一份；players、sessions、eventIds 為歸屬與唯一性保護，並非額外遊戲事件。每事件一般 2 次文件寫入，另有登記成本；未移除這些必要驗證設施。
- 強制關頁不保證觸發任何事件。下一次開啟補記 page_interrupted；duration_is_estimated=true 只代表最後可觀測的活動時間。若沒有回來，離線分析應把沒有結尾的局視為截尾，不假造結束時刻。
- 現在不提供可選的不收資料練習局（規格允許不做）。局序固定為 [5,6,7] 三局（2026-11-26 起改為 5、6、7 盤，已同步設定與 Rules snapshot）。
- 本分支移除用量統計與自由選關；原版本保存在 codex/spark-firestore（f837f44）。不刪除既有雲端或本機事件。

- 2026-11-27：Rules 的走棋檢查（moveState）改為輕量版（只驗欄位一致與被移動盤的起訖位置）。完整走法合法性重放在 6～7 盤會超過 Rules 運算式上限，造成合法事件被永久拒絕（permission-denied）。完整合法性改在離線分析以最佳解答表重新驗證。

- 2026-11-27：切換為正式蒐集模式（版本 1.7.0-collect）。事件的 is_pilot 改由 src/study.json 決定（現為 false），Schema 與 Rules 同時接受 true／false，試玩與正式資料以 is_pilot 區分（匯出：`--kind pilot` 或 `--kind formal`）。同意書文字為草稿（consent_version = collect-consent-v1），需由研究團隊／教師確認；若修改文字，必須更換 consent_version。study.json 的 materials_approved 目前仍為 false（程式未使用，僅作紀錄），待提示文字與同意說明審核完成後再改。

- 2026-12-01：取消主動提示每局 3 次的上限（max_requests_per_game 由 3 改為 99）。設定改變後 config_hash 由 fnv1a32-15ca33d2 變為 fnv1a32-29a53619，兩段資料可由此區分；自動提示的規則沒有改變。
