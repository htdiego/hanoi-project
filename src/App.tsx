import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react'
import './App.css'
import { canDecide, automaticReasons, drawAutomaticHint } from './decisions'
import hintTemplates from './hints.json'
import { drawRequestedHint, subgoalForBoard, renderHint, renderSubgoal } from './hints'
import { config } from './config'
import study from './study.json'
import { PauseClock } from './pauseClock'
import { createBoard, isSolved, moveDisk, serializeBoard, distance } from './hanoi'

import { initializeLogger, logEvent, startGame, exportEvents, logStatus, subscribeLogStatus, retryUpload, retryRejectedEvents, switchPlayer, endSession } from './logger'

const monotonicNow = () => performance.now()
const letters = ['A', 'B', 'C']
function App() {
  const autoDecisions = useRef(0)
  const noProgress = useRef(0)
  const lastDecisionAt = useRef<number | null>(null)
  const lastDecisionMove = useRef<number | null>(null)
  const gameClock = useRef(new PauseClock())
  const deadline = useRef(0)
  const illegalAttempts = useRef(0)
  const ended = useRef(false)
  const [outcome, setOutcome] = useState<'solved' | 'abandoned' | 'timeout' | null>(null)
  const operationClock = useRef(new PauseClock())
  const activeHintId = useRef<string | null>(null)
  const pauseClock = useRef(new PauseClock())
  const pickedPause = useRef({ pause_before_ms: 0, hidden_ms_in_pause: 0 })
  const visits = useRef(new Map<string, number>())
  const lastMove = useRef<{disk: number; from: number; to: number} | null>(null)
  const pickedAt = useRef(0)
  const recordStatus = useSyncExternalStore(subscribeLogStatus, logStatus)
  useEffect(() => { void initializeLogger() }, [])
  function record(type: string, data: Record<string, unknown> = {}) {
    logEvent(type, data)
  }
  const [started, setStarted] = useState(false)
  const [consent, setConsent] = useState(false)
  const [gameOrderIndex, setGameOrderIndex] = useState(1)
  const [sessionComplete, setSessionComplete] = useState(false)
  const [count, setCount] = useState(config.n_disks_per_game[0])
  const [pegs, setPegs] = useState(() => createBoard(3))
  const [selected, setSelected] = useState<number | null>(null)
  const [moves, setMoves] = useState(0)
  const [message, setMessage] = useState('點選 A 柱，選取最上面的圓盤。')
  const [hint, setHint] = useState('')
  const [requests, setRequests] = useState(0)
  const [cooldown, setCooldown] = useState(0)
  const [lastHintMove, setLastHintMove] = useState<number | null>(null)
  const solved = isSolved(pegs, count)
  const finished = solved || outcome !== null
  useEffect(() => {
    if (!started || finished) return
    const onVisibility = () => {
      const hidden = document.hidden
      const now = monotonicNow()
      pauseClock.current.visibility(hidden, now)
      operationClock.current.visibility(hidden, now)
      gameClock.current.visibility(hidden, now)
      logEvent('visibility', { state: hidden ? 'hidden' : 'visible' })
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [started, finished])
  useEffect(() => {
    if (!hint) return
    const timer = window.setTimeout(() => {
      logEvent('hint_dismissed', { dp_id: activeHintId.current, by: 'timeout' })
      activeHintId.current = null
      pauseClock.current.reset(monotonicNow(), document.hidden)
      setHint('')
    }, config.hint_display_s * 1000)
    return () => window.clearTimeout(timer)
  }, [hint])
  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => setCooldown(cooldown - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])
  const movesToHint = lastHintMove === null ? Math.max(0, config.min_moves_before_first - moves) : Math.max(0, config.cooldown_moves - (moves - lastHintMove))
  function dismissHint(by: 'move' | 'restart' | 'game_end') {
    if (activeHintId.current === null) return
    record('hint_dismissed', { dp_id: activeHintId.current, by })
    activeHintId.current = null
    setHint('')
  }
  function finishGame(result: 'solved' | 'abandoned' | 'timeout', legalMoves = moves, reason?: string) {
    if (ended.current) return
    ended.current = true
    dismissHint('game_end')
    record('game_end', { outcome: result, reason, n_legal_moves: legalMoves,
      n_illegal_attempts: illegalAttempts.current, n_requests: requests,
      active_duration_ms: gameClock.current.snapshot(monotonicNow()).pause_before_ms })
    setOutcome(result)
    setSelected(null)
    if (gameOrderIndex === config.n_disks_per_game.length && reason !== 'restart') {
      endSession('completed')
      setSessionComplete(true)
    }
  }
  useEffect(() => {
    if (!started || finished) return
    const timer = window.setInterval(() => {
      if (monotonicNow() >= deadline.current && !ended.current) {
        ended.current = true
        if (activeHintId.current !== null) {
          logEvent('hint_dismissed', { dp_id: activeHintId.current, by: 'game_end' })
          activeHintId.current = null
        }
        logEvent('game_end', { outcome: 'timeout', n_legal_moves: moves,
          n_illegal_attempts: illegalAttempts.current, n_requests: requests,
          active_duration_ms: gameClock.current.snapshot(monotonicNow()).pause_before_ms })
        setHint('')
        setSelected(null)
        setOutcome('timeout')
        if (gameOrderIndex === config.n_disks_per_game.length) { endSession('completed'); setSessionComplete(true) }
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [started, finished, moves, requests, gameOrderIndex])
  function reset(n = count, play = started, order = gameOrderIndex) {
    dismissHint('restart')
    if (started && !finished) finishGame('abandoned', moves, 'restart')
    if (play) {
      startGame(n, serializeBoard(createBoard(n)), order, consent)
    }
    const now = monotonicNow()
    gameClock.current.reset(now, document.hidden)
    deadline.current = now + config.game_time_limit_s * 1000
    illegalAttempts.current = 0
    autoDecisions.current = 0
    noProgress.current = 0
    lastDecisionAt.current = null
    lastDecisionMove.current = null
    ended.current = false
    setOutcome(null)
    pauseClock.current.reset(now, document.hidden)
    visits.current = new Map([[serializeBoard(createBoard(n)), 1]])
    lastMove.current = null
    setHint('')
    setRequests(0)
    setCooldown(0)
    setLastHintMove(null)
    setCount(n)
    setPegs(createBoard(n))
    setSelected(null)
    setMoves(0)
    setMessage('點選有圓盤的柱子，開始新的挑戰。')
  }
  function nextPlayer() {
    reset(config.n_disks_per_game[0], false, 1)
    switchPlayer()
    setConsent(false)
    setGameOrderIndex(1)
    setSessionComplete(false)
    setStarted(false)
    setMessage('已建立新的匿名代碼，請下一位玩家開始練習。')
  }
  function nextGame() {
    const nextIndex = gameOrderIndex + 1
    setGameOrderIndex(nextIndex)
    reset(config.n_disks_per_game[nextIndex - 1], true, nextIndex)
  }
  function pick(target: number) {
    if (!started || finished || ended.current) return
    if (monotonicNow() >= deadline.current) { finishGame('timeout'); return }
    if (selected === null) {
      if (!pegs[target].length) { setMessage('這根柱子沒有圓盤，請選另一根。'); return }
      pickedAt.current = monotonicNow()
      operationClock.current.reset(pickedAt.current, document.hidden)
      pickedPause.current = pauseClock.current.snapshot(pickedAt.current)
      setSelected(target)
      setMessage(`已選取 ${letters[target]} 柱的圓盤，請點選目的柱。`)
      return
    }
    if (selected === target) { setSelected(null); setMessage('已取消選取，請重新選擇。'); return }
    const result = moveDisk(pegs, selected, target)
    const afterKey = serializeBoard(result.board)
    const visitCount = (visits.current.get(afterKey) || 0) + (result.legal ? 1 : 0)
    const disk = pegs[selected].at(-1)!
    const previous = lastMove.current
    const droppedAt = monotonicNow()
    const operation = operationClock.current.snapshot(droppedAt)
    record('move', {
      operation_duration_ms: droppedAt - pickedAt.current,
      active_operation_ms: operation.pause_before_ms,
      hidden_ms_in_operation: operation.hidden_ms_in_pause,
      ...pickedPause.current,
      disk, from_peg: selected, to_peg: target,
      dist_before: distance(pegs), dist_after: distance(result.board),
      is_optimal: result.legal && distance(result.board) === distance(pegs) - 1,
      is_reverse: result.legal && previous !== null && previous.disk === disk && previous.from === target && previous.to === selected,
      visit_count_after: visitCount,
      is_legal: result.legal, move_idx: result.legal ? moves + 1 : null,
      t_pick_ms: pickedAt.current, t_drop_ms: droppedAt,
      state_before: serializeBoard(pegs), state_after: serializeBoard(result.board), hint_visible: Boolean(hint),
    })
    pauseClock.current.reset(droppedAt, document.hidden)
    if (!result.legal) {
      illegalAttempts.current++
      setSelected(null)
      setMessage('大圓盤不能放在小圓盤上，試試另一根柱子。')
      return
    }
    noProgress.current = distance(result.board) < distance(pegs) ? 0 : noProgress.current + 1
    visits.current.set(afterKey, visitCount)
    lastMove.current = { disk, from: selected, to: target }
    const next = result.board
    dismissHint('move')
    if (isSolved(next, count)) finishGame('solved', moves + 1)
    setPegs(next)
    setMoves(moves + 1)
    setSelected(null)
    setMessage(isSolved(next, count) ? '挑戰完成！你成功把所有圓盤移到 C 柱了。' : '移動成功，想一想下一步。')
  }
  function requestHint() {
    if (!started || finished || requests >= config.max_requests_per_game || cooldown > 0 || movesToHint > 0) return
    if (ended.current) return
    if (monotonicNow() >= deadline.current) { finishGame('timeout'); return }
    showDecision(['requested'])
  }
  function showDecision(reasons: string[]) {
    const now = monotonicNow()
    if (!canDecide(moves, now, lastDecisionMove.current, lastDecisionAt.current)) return
    const requested = reasons.includes('requested')
    if (!requested && autoDecisions.current >= config.max_dp_per_game) return
    const rngDraw = crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296
    const arm = requested ? drawRequestedHint(rngDraw) : drawAutomaticHint(rngDraw)
    const dpId = crypto.randomUUID()
    lastDecisionAt.current = now
    lastDecisionMove.current = moves
    if (requested) {
      record('hint_requested', { dp_id: dpId })
      setRequests(requests + 1)
    } else autoDecisions.current++
    record('decision_point', { dp_id: dpId, move_idx: moves, trigger_reasons: reasons,
      state: serializeBoard(pegs), dist: distance(pegs),
      pause_ms: selected === null ? pauseClock.current.snapshot(now).pause_before_ms : 0,
      moves_since_progress: noProgress.current,
      probs: requested ? config.requested_arm_probs : config.arm_probs, arm, rng_draw: rngDraw })
    if (arm !== 'none') {
      const params = arm === 'review' ? lastMove.current : arm === 'subgoal' ? subgoalForBoard(pegs)?.params ?? null : null
      const template = hintTemplates[arm]
      const text = arm === 'subgoal' && params ? renderSubgoal(hintTemplates.subgoal, params) : renderHint(template.text, arm === 'review' ? lastMove.current : null)
      activeHintId.current = dpId
      record('hint_shown', { dp_id: dpId, arm, text_id: template.id, text_rendered: text, params })
      setHint(text)
    }
    setLastHintMove(moves)
    setCooldown(config.cooldown_seconds)
  }
  const checkAutomaticHint = useEffectEvent(() => {
    if (!started || finished || ended.current || document.hidden || selected !== null || monotonicNow() >= deadline.current) return
    const reasons = automaticReasons(moves, pauseClock.current.snapshot(monotonicNow()).pause_before_ms, noProgress.current)
    if (reasons.length) showDecision(reasons)
  })
  useEffect(() => {
    if (!started || finished) return
    const timer = window.setInterval(() => checkAutomaticHint(), 250)
    return () => window.clearInterval(timer)
  }, [started, finished])
  return (
    <main className="shell">
      <header><a className="brand" href="./"><span className="brand-mark">▥</span> 河內塔 <span className="brand-en">HANOI</span></a><span className="prototype">資料蒐集 · 組員試玩</span></header>
      <section className="intro"><span className="eyebrow">一步一步，找到你的解法</span><h1>小小圓盤，大大挑戰。</h1><p>把所有圓盤從 A 柱移到 C 柱。慢慢想，每一步都是新的發現。</p></section>
      {!started && <section className="welcome" aria-labelledby="welcome-title"><div><span className="eyebrow">準備好了嗎？</span><h2 id="welcome-title">開始匿名試玩</h2><p>閱讀下方三個規則，本次依序進行 {config.n_disks_per_game.map(n => `${n} 盤`).join("、")}，共 {config.n_disks_per_game.length} 局。點選來源柱，再點選目的柱即可移動。</p><p className="practice-note">匿名操作先存在此裝置，再傳送至{recordStatus.target}。此版本僅供組員試玩；提示文字與同意說明尚待研究團隊審核。</p><label className="consent"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />{study.consent_text}</label></div><button className="primary" disabled={!recordStatus.ready || !consent} onClick={() => { reset(count, true); setStarted(true) }}>{recordStatus.ready ? '開始第 1 局 →' : '正在準備紀錄…'}</button></section>}
      {started && finished && <section className="completion" aria-labelledby="complete-title"><div><h2 id="complete-title">{solved ? '挑戰完成！' : outcome === 'timeout' ? '這局時間到了' : '這局已結束'}</h2><p>第 {gameOrderIndex} 局，共完成 {moves} 步。{sessionComplete ? '本次試玩結束，謝謝參與。請等待待傳送歸零。' : '準備好後繼續下一局。'}</p></div>{!sessionComplete && <button className="primary" onClick={nextGame}>開始下一局 →</button>}{sessionComplete && <button className="primary" onClick={nextPlayer}>換下一位玩家</button>}</section>}
      <section className="game" aria-label="河內塔遊戲">
        <div className="toolbar"><div><span className="section-label">第 {gameOrderIndex} / {config.n_disks_per_game.length} 局</span><div className="levels">{config.n_disks_per_game.map((n, i) => <span key={i} className={gameOrderIndex === i + 1 ? 'active' : ''}>{n} 個圓盤</span>)}</div></div><div className="steps"><span>已走步數</span><strong>{String(moves).padStart(2, '0')}</strong></div></div>
        <div className="board">{pegs.map((peg, i) => <button key={i} className={`peg ${selected === i ? 'selected' : ''} ${i === 2 ? 'goal' : ''}`} aria-label={`${letters[i]} 柱，${peg.length} 個圓盤${selected === i ? '，已選取' : ''}`} aria-pressed={selected === i} disabled={!started || finished} onClick={() => pick(i)}><span className="peg-caption">{i === 0 ? '出發點' : i === 2 ? '目的地' : '中轉站'}</span><span className="post"/><span className="disks">{peg.map((disk, j) => <span key={disk} className={`disk disk-${disk} ${selected === i && j === peg.length - 1 ? 'lifted' : ''}`} style={{ width: `${32 + disk * 12}%` }}>{disk}</span>)}</span><span className="base"/><span className="peg-letter">{letters[i]}</span></button>)}</div>
        <div className={`feedback ${solved ? 'success' : ''}`} role="status"><span>{solved ? '✓' : '◎'}</span>{started ? message : '閱讀規則並確認同意後，按「開始第 1 局」。'}</div>
        <aside className="hint-panel" aria-label="提示區"><div className="hint-copy"><span className="section-label">思考小幫手</span><p role="status">{hint || (solved ? '挑戰已完成，下一局再一起思考。' : '需要一點靈感嗎？提示會出現在這裡。')}</p><small>{!started ? '開始後可使用。' : requests >= config.max_requests_per_game ? '這局的提示次數已用完。' : cooldown > 0 || movesToHint > 0 ? `還需${movesToHint > 0 ? `完成 ${movesToHint} 步合法移動` : ''}${cooldown > 0 && movesToHint > 0 ? '，並' : ''}${cooldown > 0 ? `等待 ${cooldown} 秒` : ''}。` : `提示顯示 ${config.hint_display_s} 秒，或在下一次合法移動後消失。`}</small></div><button className="hint-button" disabled={!started || finished || requests >= config.max_requests_per_game || cooldown > 0 || movesToHint > 0} onClick={requestHint}>我要提示 <span>{config.max_requests_per_game - requests} / {config.max_requests_per_game}</span></button></aside>
        <div className="game-footer"><span>每局限時 {config.game_time_limit_s / 60} 分鐘 · 點選來源柱 → 目的柱</span><button className="restart" disabled={!started || finished} onClick={() => finishGame('abandoned', moves, 'player_requested')}>結束這局</button><button className="restart" disabled={!started || finished} onClick={() => reset()}>↻ 重新開始這局</button></div>
      </section>
      <section className="local-records" aria-label="試玩紀錄"><div><strong>試玩紀錄 · {recordStatus.target}</strong><p>匿名玩家：{recordStatus.playerId.slice(0, 8)}</p><p role="status">共 {recordStatus.count} 筆 · 已送達 {recordStatus.sent} 筆 · 待傳送 {recordStatus.pending} 筆{recordStatus.busy ? ' · 傳送中' : ''}</p>{recordStatus.legacyCount > 0 && <p>含 {recordStatus.legacyCount} 筆舊版本機紀錄，可匯出，不會自動上傳。</p>}{recordStatus.error && <p role="alert">{recordStatus.error}</p>}</div><div className="record-actions"><button className="restart" disabled={!recordStatus.ready || (started && !finished)} onClick={nextPlayer}>換下一位玩家</button><button className="restart" disabled={!recordStatus.ready || recordStatus.busy} onClick={retryUpload}>重新傳送</button>{recordStatus.rejected > 0 && <button className="restart" disabled={recordStatus.busy} onClick={() => { void retryRejectedEvents() }}>重試遭拒事件</button>}<button className="restart" disabled={!recordStatus.count} onClick={() => { void exportEvents() }}>匯出 JSONL</button></div></section>
      <section className="rules"><div className="rule-title"><span className="eyebrow">HOW TO PLAY</span><h2>三個簡單規則</h2></div><div><b>01</b><h3>一次移動一個</h3><p>每次只能拿起最上面的圓盤。</p></div><div><b>02</b><h3>小的放在上面</h3><p>大圓盤不能疊在小圓盤上。</p></div><div><b>03</b><h3>全部移到 C 柱</h3><p>保持大小順序，完成整座塔。</p></div></section>
      <footer>河內塔探索室 <span>慢慢來，思考也是遊戲的一部分。</span></footer>
    </main>
  )
}
export default App
