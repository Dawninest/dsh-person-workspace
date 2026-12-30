import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ModelPicker, route } from './pickers.jsx'
import { UserMessage, Reply } from './messages.jsx'
import { api, streamTurn } from './api.js'
import { prototypeRef, uiDesignRef } from '../core/workflow.js'
import { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { ArrowRight, Check, FilePenLine, LoaderCircle, MessageCircle, RefreshCw, Trash2 } from 'lucide-react'

const inputs = new Map()

// DSH's composer draws these three glyphs inline in InputBar, on a 16px grid.
function SendButton({ stop, pending, disabled }) {
  const label = stop ? '停止生成' : pending ? '正在发送消息' : '发送消息'
  return (
    <Tooltip label={label} side="top" delayMs={500} disabled={disabled} portal>
      <button
        className="dp-send"
        type={stop ? 'button' : 'submit'}
        aria-label={label}
        aria-busy={pending}
        disabled={disabled}
        onMouseDown={(e) => {
          if (e.button === 0) e.preventDefault()
        }}
        onClick={stop}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          {stop ? (
            <rect x="3" y="3" width="10" height="10" rx="3" fill="currentColor" />
          ) : pending ? (
            <>
              <circle
                cx="8"
                cy="8"
                r="6"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.35"
                strokeWidth="2"
              />
              <path
                d="M8 2a6 6 0 0 1 6 6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </>
          ) : (
            <path
              d="M8.3125 0.980183C8.66767 1.0531 8.97902 1.20418 9.2627 1.43233C9.48724 1.61297 9.73029 1.85793 9.97949 2.10714L14.707 6.83468L13.293 8.24874L9 3.95577V15.0417H7V3.95577L2.70703 8.24874L1.29297 6.83468L6.02051 2.10714C6.26971 1.85793 6.51277 1.61297 6.7373 1.43233C6.97662 1.23986 7.28445 1.04402 7.6875 0.980183C7.8973 0.947006 8.1031 0.95516 8.3125 0.980183Z"
              fill="currentColor"
            />
          )}
        </svg>
      </button>
    </Tooltip>
  )
}

function NextStep({ step, p, show, openTab }) {
  if (!step) return null
  const { action, label, reason, milestone } = step
  function open() {
    if (action === 'board' || action === 'issues') return openTab(action)
    if (action === 'uiDesign') return show('designPreview')
    if (action === 'issue') {
      const issue = p.issues.find((i) => i.n === step.issue)
      if (issue) show('issue', { ...issue, milestone: milestone ?? '' })
    } else if (action === 'task') {
      const task = p.v.tasks.find((w) => w.i === step.task)
      if (task) show('task', task)
    } else if (action === 'start') show('start', { milestone })
    else show(action)
  }
  return (
    <div className="dp-next">
      <strong>下一步</strong>
      {reason}
      {action !== 'draft' && action !== 'sync' && (action !== 'uiDesign' || p.v?.uiDesign) && (
        <button type="button" onClick={open}>
          {label}
          <ArrowRight aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

export function Chat({ p, show, refresh, openTab, selectModel, selecting, previewOpen }) {
  const [dialog, setDialog] = useState(null)
  const [pendingAction, setPendingAction] = useState(null)
  const sending = pendingAction !== null
  const [err, setErr] = useState('')
  const [models, setModels] = useState(null)
  const [input, type] = useState(inputs.get(p.id) || '')
  const [discarding, discard] = useState(false)
  const [retry, retryLoad] = useState(0)
  const scroller = useRef(null)
  const messages = useRef(null)
  const area = useRef(null)
  const follow = useRef(true)
  const lastTop = useRef(0)
  const requests = useRef(0)
  const submitting = useRef(false)
  const key = 'dsh-pro:model:' + p.id
  const turns = dialog?.turns || []
  const last = turns.at(-1)
  const live = dialog?.live
  const draft = dialog?.draft
  const busy = sending || !!live || selecting
  const model = p.model && models?.find((m) => route(m) === route(p.model))

  function change(value) {
    type(value)
    if (value) inputs.set(p.id, value)
    else inputs.delete(p.id)
  }
  useEffect(() => {
    let mounted = true
    setModels(null)
    api({ op: 'chatModels', pid: p.id })
      .then((items) => {
        if (!mounted) return
        setModels(items)
        if (!p.model && items.length) {
          const previous = localStorage.getItem(key) || (p.lastChatModel && route(p.lastChatModel))
          const initial = previous
            ? items.find((m) => route(m) === previous)
            : items.find((m) => m.preferred) || items[0]
          if (initial) selectModel(initial, true)
        }
      })
      .catch(() => {
        if (mounted) setModels([])
      })
    return () => {
      mounted = false
    }
  }, [p.id, retry])
  const liveId = live?.id
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  useEffect(() => {
    if (sending || liveId) return
    let active = true,
      timer
    async function read() {
      if (submitting.current) return
      const id = ++requests.current
      try {
        const data = await api({ op: 'chatRead', pid: p.id })
        if (active && requests.current === id) setDialog(data)
      } catch (e) {
        if (active && requests.current === id) {
          setErr(e.message)
          timer = setTimeout(read, 2200)
        }
      }
    }
    read()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [p.id, p.rev, sending, liveId, retry])

  useEffect(() => {
    if (!liveId || sending) return
    const controller = new AbortController()
    const { signal } = controller
    let timer
    const publish = (text, web) =>
      setDialog((prev) => (prev?.live?.id === liveId ? { ...prev, live: { id: liveId, text, web } } : prev))
    async function followTurn() {
      try {
        await streamTurn(p.id, liveId, signal, publish)
      } catch {
        // Recover from a disconnected or buffered host without replaying the prompt.
        if (signal.aborted) return
      }
      try {
        if (signal.aborted || submitting.current) return
        const next = await api({ op: 'chatRead', pid: p.id })
        if (signal.aborted || submitting.current) return
        setDialog(next)
        if (next.live?.id !== liveId) {
          refreshRef.current()
          return
        }
      } catch {
        if (signal.aborted) return
      }
      timer = setTimeout(followTurn, 900)
    }
    followTurn()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [p.id, liveId, sending, retry])
  useEffect(() => {
    discard(false)
  }, [draft?.id])
  useLayoutEffect(() => {
    const box = scroller.current
    const pin = () => {
      if (follow.current && box.clientHeight) {
        box.scrollTop = box.scrollHeight
        lastTop.current = box.scrollTop
      }
    }
    const observer = new ResizeObserver(pin)
    observer.observe(box)
    observer.observe(messages.current)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const box = area.current
    box.style.height = 'auto'
    box.style.height = Math.min(box.scrollHeight, 176) + 'px'
  }, [input])

  async function send(action) {
    if (submitting.current || !dialog) return
    if (action === 'chat' && (busy || !model || !input.trim())) return
    if (action === 'retry' && (busy || !model)) return
    if (action === 'organize' && (busy || !model || input.trim())) return
    submitting.current = true
    requests.current++
    setPendingAction(action)
    setErr('')
    follow.current = true
    try {
      const data = await api({
        op: action === 'chatStop' || action === 'discardDraft' ? action : 'chat',
        pid: p.id,
        model,
        last: last?.id || null,
        turn: live?.id,
        text: action === 'chat' ? input.trim() : undefined,
        retry: action === 'retry',
        organize: action === 'organize',
        draftId: draft?.id,
        prototypeRef: action === 'chat' ? prototypeRef(p.v) : undefined,
        uiDesignRef: action === 'chat' ? uiDesignRef(p.v) : undefined,
        previewOpen: action === 'chat' ? previewOpen : undefined,
      })
      setDialog(data)
      if (action === 'chat' && inputs.get(p.id) === input) change('')
      area.current?.focus()
      refresh()
    } catch (e) {
      setErr(e.message)
      refresh()
    } finally {
      submitting.current = false
      setPendingAction(null)
    }
  }

  return (
    <div className={'dp-chat' + (last ? ' has-turns' : '')}>
      <div
        className="dp-thread"
        ref={scroller}
        role="log"
        aria-label="项目对话"
        onScroll={(e) => {
          const el = e.currentTarget
          if (!el.clientHeight) return
          // A delayed scroll event can arrive after the viewport has shrunk.
          // Moving up leaves follow mode; a resize at the same offset does not.
          if (el.scrollHeight - el.scrollTop - el.clientHeight <= 6) follow.current = true
          else if (el.scrollTop < lastTop.current) follow.current = false
          lastTop.current = el.scrollTop
        }}
      >
        {!last && dialog && (
          <div className="dp-greeting">
            <MessageCircle />
            <h1>想在 {p.name.split('/').at(-1)} 里做什么？</h1>
            <p>从一句想法开始，和 AI 一起梳理需求。</p>
          </div>
        )}
        <div className="dp-messages" ref={messages}>
          {turns.map((t) => (
            <div key={t.id} className="dp-turn">
              <UserMessage text={t.text} at={t.at} />
              {(t.reply || t.interrupted || t.web || liveId === t.id) && (
                <Reply
                  text={t.reply || t.interrupted || (liveId === t.id ? live.text : '')}
                  streaming={liveId === t.id}
                  organize={t.organize}
                  action={t.action?.kind}
                  web={liveId === t.id ? live.web : t.web}
                />
              )}
              {t.issue && (
                <a href={p.url + '/issues/' + t.issue} target="_blank" rel="noreferrer">
                  <Check />
                  查看 Issue #{t.issue}
                </a>
              )}
              {t.uiRef && p.v?.uiDesign && t.uiRef === uiDesignRef(p.v) &&
                (t !== last || dialog.nextStep?.action !== 'uiDesign') && (
                <div className="dp-next">
                  <button type="button" onClick={() => show('designPreview')}>
                    查看 UI 方案 <ArrowRight aria-hidden="true" />
                  </button>
                </div>
              )}
              {t === last && !busy && !t.error && dialog.rev === p.rev && (
                <NextStep step={dialog.nextStep} p={p} show={show} openTab={openTab} />
              )}
              {t.error && (
                <div className="dp-chat-status">
                  {t.error}
                  {t === last && !p.pending?.draftId && (
                    <button disabled={busy || !model} onClick={() => send('retry')}>
                      <RefreshCw />
                      重试
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
          {sending && !live && (
            <div className="dp-chat-status">
              <LoaderCircle className="spin" />
              正在处理…
            </div>
          )}
        </div>
      </div>
      <div className="dp-write">
        {draft && (
          <div className="dp-draft">
            <FilePenLine />
            <div>
              <small>需求草稿 · 尚未提交</small>
              <strong>{draft.title}</strong>
            </div>
            {discarding ? (
              <>
                <button onClick={() => discard(false)}>取消</button>
                <button className="dp-delete" disabled={busy} onClick={() => send('discardDraft')}>
                  确认丢弃
                </button>
              </>
            ) : (
              <>
                <button onClick={() => show('draftPreview')}>
                  查看草稿
                </button>
                <button aria-label="丢弃草稿" disabled={busy || !!p.pending} onClick={() => discard(true)}>
                  <Trash2 />
                </button>
              </>
            )}
          </div>
        )}

        {err && (
          <div className="dp-chat-status" role="alert">
            {err}
            <button
              onClick={() => {
                setErr('')
                retryLoad((n) => n + 1)
              }}
            >
              刷新
            </button>
          </div>
        )}
        {models && !model && !selecting && (
          <div className="dp-chat-status">
            {models.length
              ? '当前项目模型不可用，请在右下角重新选择。'
              : '请在 DSH 的模型设置中配置可用模型。'}
            <button onClick={() => retryLoad((n) => n + 1)}>
              <RefreshCw />
              重新加载
            </button>
          </div>
        )}
        <form
          className="dp-composer"
          onSubmit={(e) => {
            e.preventDefault()
            send('chat')
          }}
        >
          <textarea
            ref={area}
            rows={1}
            aria-label="和 AI 聊需求"
            placeholder="描述你的想法，或继续讨论当前项目…"
            value={input}
            maxLength={8000}
            onChange={(e) => change(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault()
                if (!e.repeat) send('chat')
              }
            }}
          />
          <div className="dp-compose-actions">
            <button
              type="button"
              onClick={() => send('organize')}
              title={
                input.trim()
                  ? '先发送输入框里的内容'
                  : !last
                    ? '先和 AI 聊聊你的想法'
                    : '将对话整理成可编辑的需求和验收条件'
              }
              disabled={
                busy ||
                !!input.trim() ||
                !model ||
                !turns.some((t) => !t.organize && t.reply) ||
                !!p.pending?.draftId
              }
            >
              <FilePenLine />
              {draft ? '更新草稿' : '整理需求'}
            </button>
            <span className="space" />
            <ModelPicker
              models={models}
              model={model}
              busy={busy}
              openBoard={() => openTab('board')}
              onChange={selectModel}
            />
            <SendButton
              stop={live ? () => send('chatStop') : undefined}
              pending={sending && !live && pendingAction !== 'discardDraft'}
              disabled={live ? sending : busy || !dialog || !input.trim() || !model || !!p.pending?.draftId}
            />
          </div>
        </form>
      </div>
    </div>
  )
}
