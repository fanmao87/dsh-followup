/**
 * dsh-followup client half.
 *
 *  - Native chat text interaction: right-click on a selection shows a small
 *    「追问 / 复制」 surface (keyed slot conversation.chat.text-interaction).
 *  - A right-sidebar page tab (kind `followup`) hosting one panel with:
 *    thread history (tree), model + reasoning-effort pickers, streaming answers,
 *    and nested follow-up (right-click a selection inside a panel message).
 *
 * Threads are stored per session in localStorage; the host API is stateless:
 * the main session context is always read live from the main session surface.
 */
window.__ModuleLoader__.load({
  id: 'dsh-followup',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useMemo, Component } = React

    const INTERACTION_ID = 'followup'
    const TAB_ID = 'dsh-followup:panel'
    const TAB_KIND = 'followup'
    const STORAGE_PREFIX = 'dsh-followup.v1.'
    const MAX_QUOTE_CHARS = 12000
    const MAX_THREADS = 80

    // ── Copy ────────────────────────────────────────────────────────────────
    const IS_ZH = typeof navigator !== 'undefined' && /^zh/i.test(navigator.language || '')
    const LANG_CODE = IS_ZH ? 'zh' : 'en'
    const TXT = IS_ZH
      ? {
          tabTitle: '追问',
          tabDesc: '选中文本，在当前会话上下文里追问',
          ask: '追问',
          copy: '复制',
          copied: '已复制',
          copyFailed: '复制失败',
          history: '历史',
          newHint: '在对话中选中文本，右键选择「追问」即可开始；追问面板里也可以继续选中文字嵌套追问。',
          emptyThreads: '还没有追问。',
          quote: '引用',
          you: '你',
          assistant: '助手',
          model: '模型',
          effort: '推理强度',
          effortDefault: '默认',
          effortUnsupported: '该模型未提供推理强度选项',
          effortNone: '不支持',
          send: '发送',
          stop: '停止',
          retry: '重试',
          inputPlaceholder: '继续追问…（Enter 发送，Shift+Enter 换行）',
          streaming: '生成中…',
          stopped: '已停止',
          error: '出错了',
          emptyAnswer: '（没有文本输出）',
          streamInterrupted: '连接中断，没有收到完整回答。',
          deleteTip: '删除该追问及其子追问',
          parent: '上级追问',
          backToParent: '回到上级',
          loadingModels: '正在加载模型…',
          modelLoadFailed: '模型列表加载失败：',
          noModels: '没有可用模型',
          modelUnavailable: '请先选择模型',
          staleModel: '（不在目录中）',
          busy: '还在生成中，请先等待或停止当前回答。',
          panelCrash: '追问面板出错了：',
          panelCrashHint: '错误已被隔离；可点击重试，或切换到其他会话后再返回。',
          retryPanel: '重试',
          historyEmpty: '暂无历史追问',
        }
      : {
          tabTitle: 'Follow-up',
          tabDesc: 'Ask about selected text with the current conversation as context',
          ask: 'Ask',
          copy: 'Copy',
          copied: 'Copied',
          copyFailed: 'Copy failed',
          history: 'History',
          newHint: 'Select text in the conversation, then right-click and choose "Ask". You can also select text inside a follow-up answer to ask a nested follow-up.',
          emptyThreads: 'No follow-ups yet.',
          quote: 'Quote',
          you: 'You',
          assistant: 'Assistant',
          model: 'Model',
          effort: 'Reasoning',
          effortDefault: 'Default',
          effortUnsupported: 'This model exposes no reasoning-effort options',
          effortNone: 'N/A',
          send: 'Send',
          stop: 'Stop',
          retry: 'Retry',
          inputPlaceholder: 'Ask a follow-up… (Enter to send, Shift+Enter for a newline)',
          streaming: 'Generating…',
          stopped: 'Stopped',
          error: 'Error',
          emptyAnswer: '(no text output)',
          streamInterrupted: 'The connection ended before a complete answer arrived.',
          deleteTip: 'Delete this follow-up and its nested follow-ups',
          parent: 'Parent follow-up',
          backToParent: 'Back to parent',
          loadingModels: 'Loading models…',
          modelLoadFailed: 'Could not load models: ',
          noModels: 'No models available',
          modelUnavailable: 'Choose a model first',
          staleModel: ' (not in catalog)',
          busy: 'A response is still generating; wait or stop it first.',
          panelCrash: 'The follow-up panel hit an error: ',
          panelCrashHint: 'The error was contained; retry, or switch sessions and come back.',
          retryPanel: 'Retry',
          historyEmpty: 'No follow-up history',
        }

    // ── Theme colors (only --dsw-alias-* tokens) ────────────────────────────
    const C = {
      bg: 'var(--dsw-alias-bg-base)',
      layer1: 'var(--dsw-alias-bg-layer-1)',
      layer2: 'var(--dsw-alias-bg-layer-2)',
      overlay: 'var(--dsw-alias-bg-overlay)',
      border1: 'var(--dsw-alias-border-l1)',
      border2: 'var(--dsw-alias-border-l2)',
      primary: 'var(--dsw-alias-brand-primary)',
      primaryFill: 'var(--dsw-alias-button-primary-fill)',
      primaryHover: 'var(--dsw-alias-button-primary-hover)',
      onPrimary: 'var(--dsw-alias-label-primary-foreground)',
      text: 'var(--dsw-alias-label-primary)',
      text2: 'var(--dsw-alias-label-secondary)',
      error: 'var(--dsw-alias-state-error-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      success: 'var(--dsw-alias-state-success-primary)',
    }

    const S = {
      root: {
        display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, width: '100%',
        boxSizing: 'border-box', background: C.bg, color: C.text, fontSize: 13, lineHeight: 1.5, overflow: 'hidden',
      },
      header: {
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
        padding: '8px 10px', borderBottom: '1px solid ' + C.border1, flexShrink: 0,
      },
      title: { fontWeight: 600, fontSize: 13 },
      history: {
        flexShrink: 0, maxHeight: '38%', overflowY: 'auto', borderBottom: '1px solid ' + C.border1,
        padding: '6px 8px', background: C.layer1,
      },
      historyRow: { display: 'flex', alignItems: 'center', gap: 4, padding: '1px 0' },
      threadWrap: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 },
      threadHead: { flexShrink: 0, padding: '8px 10px 0' },
      quote: { borderLeft: '3px solid ' + C.primary, background: C.layer1, padding: '6px 8px', borderRadius: 4, marginBottom: 6 },
      quoteLabel: { fontSize: 11, color: C.text2, marginBottom: 2 },
      quoteText: { fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 96, overflowY: 'auto', color: C.text },
      modelRow: { display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px', flexShrink: 0, flexWrap: 'wrap' },
      select: {
        font: 'inherit', fontSize: 12, padding: '3px 6px', borderRadius: 6, border: '1px solid ' + C.border2,
        background: C.layer2, color: C.text, outline: 'none', minWidth: 0, maxWidth: '100%',
      },
      smallLabel: { fontSize: 11, color: C.text2, flexShrink: 0 },
      messages: { flex: 1, minHeight: 0, overflowY: 'auto', padding: '8px 10px' },
      msg: { marginBottom: 10 },
      msgRole: { fontSize: 11, color: C.text2, marginBottom: 2 },
      msgUser: { background: C.layer2, borderRadius: 6, padding: '6px 8px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: C.text },
      msgAssistant: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: C.text },
      meta: { fontSize: 11, color: C.text2, marginTop: 2 },
      error: { fontSize: 12, color: C.error, marginTop: 3, whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
      composerRow: { display: 'flex', gap: 6, alignItems: 'flex-end', padding: '8px 10px', borderTop: '1px solid ' + C.border1, flexShrink: 0 },
      textarea: {
        flex: 1, minWidth: 0, resize: 'none', fontSize: 12, lineHeight: 1.5, padding: '6px 8px',
        borderRadius: 6, border: '1px solid ' + C.border2, background: C.layer2, color: C.text,
        outline: 'none', fontFamily: 'inherit',
      },
      sendBtn: { flexShrink: 0, height: 32, padding: '0 12px' },
      welcome: {
        flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center',
        gap: 10, padding: 20, textAlign: 'center', color: C.text2,
      },
      hint: { fontSize: 12, color: C.text2, padding: '4px 2px' },
      notice: { fontSize: 12, color: C.warn, padding: '0 10px 6px' },
      crash: { padding: 14, color: C.error, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 6 },
    }

    // ── Generic helpers ─────────────────────────────────────────────────────
    function uid() {
      try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
      } catch { /* fall through */ }
      return 'fu-' + String(Date.now()) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
    }

    function clipText(text, max) {
      if (typeof text !== 'string') return ''
      if (text.length <= max) return text
      return text.slice(0, max) + '…'
    }

    function messageOf(error) {
      if (error && typeof error === 'object' && typeof error.message === 'string') return error.message
      return String(error)
    }

    function safeReadText(request) {
      try {
        const text = request.readText()
        return typeof text === 'string' ? text : null
      } catch {
        return null
      }
    }

    async function copyText(text) {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch { /* fall through to execCommand */ }
      try {
        const area = document.createElement('textarea')
        area.value = text
        area.style.position = 'fixed'
        area.style.left = '-1000px'
        area.style.top = '0'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.focus()
        area.select()
        const ok = document.execCommand('copy')
        area.remove()
        return !!ok
      } catch {
        return false
      }
    }

    function nodeElement(node) {
      if (!node) return null
      if (node.nodeType === 1) return node
      return node.parentElement || null
    }

    function pickEffortFor(modelInfo, requested) {
      const reasoning = modelInfo && modelInfo.reasoning
      if (!reasoning || !Array.isArray(reasoning.efforts) || reasoning.efforts.length === 0) return ''
      if (typeof requested === 'string' && requested && reasoning.efforts.some(e => e && e.id === requested)) return requested
      if (typeof reasoning.defaultEffort === 'string' && reasoning.efforts.some(e => e && e.id === reasoning.defaultEffort)) return reasoning.defaultEffort
      return ''
    }

    function flattenCatalog(groups) {
      const flat = []
      if (!Array.isArray(groups)) return flat
      for (const group of groups) {
        if (!group || typeof group.id !== 'string' || !Array.isArray(group.models)) continue
        for (const model of group.models) {
          if (!model || typeof model.id !== 'string') continue
          flat.push({
            provider: group.id,
            groupId: group.id,
            groupName: typeof group.name === 'string' ? group.name : group.id,
            key: group.id + '\u0001' + model.id,
            model,
          })
        }
      }
      return flat
    }

    function modelMetaOf(modelUsed, flat) {
      if (!modelUsed || typeof modelUsed.provider !== 'string' || typeof modelUsed.model !== 'string') return ''
      const item = flat.find(x => x.provider === modelUsed.provider && x.model.id === modelUsed.model)
      const modelName = item ? item.model.name : modelUsed.provider + '/' + modelUsed.model
      let effort = TXT.effortDefault
      if (typeof modelUsed.reasoningEffort === 'string' && modelUsed.reasoningEffort) {
        const match = item && item.model.reasoning && Array.isArray(item.model.reasoning.efforts)
          ? item.model.reasoning.efforts.find(e => e && e.id === modelUsed.reasoningEffort)
          : null
        effort = match ? match.name : modelUsed.reasoningEffort
      }
      return modelName + ' · ' + TXT.effort + ' ' + effort
    }

    // ── Storage ─────────────────────────────────────────────────────────────
    function storageKey(sessionId) {
      return STORAGE_PREFIX + String(sessionId || '')
    }

    function normalizeStoredModel(value) {
      if (!value || typeof value !== 'object' || typeof value.provider !== 'string' || typeof value.model !== 'string') {
        return { provider: '', model: '' }
      }
      return {
        provider: value.provider,
        model: value.model,
        ...(typeof value.reasoningEffort === 'string' && value.reasoningEffort !== '' ? { reasoningEffort: value.reasoningEffort } : {}),
      }
    }

    function normalizeStoredMessage(value, index) {
      if (!value || typeof value !== 'object') return null
      const role = value.role === 'assistant' ? 'assistant' : value.role === 'user' ? 'user' : null
      if (role === null) return null
      const text = typeof value.text === 'string' ? value.text : ''
      const base = { role, text, createdAt: typeof value.createdAt === 'number' ? value.createdAt : index }
      if (role === 'user') return base
      let status = value.status
      if (status !== 'done' && status !== 'stopped' && status !== 'error') status = status === 'streaming' ? 'stopped' : 'done'
      const out = { ...base, status }
      if (value.modelUsed && typeof value.modelUsed === 'object') {
        const used = normalizeStoredModel(value.modelUsed)
        if (used.provider && used.model) out.modelUsed = used
      }
      if (typeof value.error === 'string' && value.error) out.error = value.error
      return out
    }

    function loadThreads(sessionId) {
      try {
        const raw = window.localStorage.getItem(storageKey(sessionId))
        if (!raw) return []
        const data = JSON.parse(raw)
        const list = Array.isArray(data) ? data : data && Array.isArray(data.threads) ? data.threads : []
        const out = []
        for (const value of list) {
          if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !value.id) continue
          const messages = Array.isArray(value.messages)
            ? value.messages.map((m, i) => normalizeStoredMessage(m, i)).filter(Boolean)
            : []
          out.push({
            id: value.id,
            sessionId,
            parentThreadId: typeof value.parentThreadId === 'string' && value.parentThreadId ? value.parentThreadId : null,
            requestId: typeof value.requestId === 'string' && value.requestId ? value.requestId : null,
            quote: typeof value.quote === 'string' ? clipText(value.quote, MAX_QUOTE_CHARS) : '',
            model: normalizeStoredModel(value.model),
            messages,
            createdAt: typeof value.createdAt === 'number' ? value.createdAt : Date.now(),
            updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : Date.now(),
          })
        }
        return out.sort((a, b) => a.createdAt - b.createdAt)
      } catch (error) {
        console.warn('[dsh-followup] could not read stored threads:', error)
        return []
      }
    }

    function saveThreads(sessionId, threads) {
      try {
        window.localStorage.setItem(storageKey(sessionId), JSON.stringify({ version: 1, threads }))
      } catch (error) {
        console.warn('[dsh-followup] could not persist threads (storage quota?):', error)
      }
    }

    function pickLatestThreadId(list) {
      let best = null
      for (const thread of list) {
        if (best === null || (thread.updatedAt || 0) > (best.updatedAt || 0)) best = thread
      }
      return best ? best.id : null
    }

    function limitThreads(list) {
      if (!Array.isArray(list) || list.length <= MAX_THREADS) return list
      const sorted = list.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      const kept = new Set(sorted.slice(sorted.length - MAX_THREADS).map(t => t.id))
      return list.filter(t => kept.has(t.id))
    }

    function pickHistory(messages) {
      const out = []
      if (!Array.isArray(messages)) return out
      for (const message of messages) {
        if (!message || typeof message.text !== 'string' || message.text.trim() === '') continue
        if (message.role === 'user') out.push({ role: 'user', text: message.text })
        else if (message.role === 'assistant' && (message.status === 'done' || message.status === 'stopped')) {
          out.push({ role: 'assistant', text: message.text })
        }
      }
      return out
    }

    function buildThreadTree(threads) {
      const byId = new Map(threads.map(t => [t.id, t]))
      const children = new Map()
      const roots = []
      for (const thread of threads) {
        if (thread.parentThreadId && byId.has(thread.parentThreadId)) {
          if (!children.has(thread.parentThreadId)) children.set(thread.parentThreadId, [])
          children.get(thread.parentThreadId).push(thread)
        } else {
          roots.push(thread)
        }
      }
      roots.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      for (const list of children.values()) list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      const rows = []
      const walk = (thread, depth) => {
        rows.push({ thread, depth })
        if (depth > 24) return
        for (const child of children.get(thread.id) || []) walk(child, depth + 1)
      }
      for (const root of roots) walk(root, 0)
      return rows
    }

    function threadLabel(thread) {
      const first = thread.messages.find(m => m.role === 'user' && typeof m.text === 'string' && m.text.trim() !== '')
      const source = first ? first.text : thread.quote || TXT.newHint
      const oneLine = source.replace(/\s+/g, ' ').trim()
      return clipText(oneLine, 48) || '…'
    }

    // ── Shared UI pieces ────────────────────────────────────────────────────
    function Btn(props) {
      const [hover, setHover] = useState(false)
      const { primary, style, disabled, children, ...rest } = props
      const base = {
        font: 'inherit', fontSize: 12, lineHeight: 1.4, cursor: disabled ? 'not-allowed' : 'pointer',
        borderRadius: 6, padding: '3px 9px', border: '1px solid ' + (primary ? 'transparent' : C.border2),
        background: primary ? C.primaryFill : 'transparent', color: primary ? C.onPrimary : C.text,
        opacity: disabled ? 0.5 : 1, whiteSpace: 'nowrap', ...style,
      }
      if (hover && !disabled) {
        if (primary) base.background = C.primaryHover
        else base.background = C.layer2
      }
      return h('button', {
        type: 'button', disabled: !!disabled,
        onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false),
        ...rest, style: base,
      }, children)
    }

    class PanelBoundary extends Component {
      constructor(props) {
        super(props)
        this.state = { error: null, resetKey: props.resetKey }
        this.retry = this.retry.bind(this)
      }

      static getDerivedStateFromError(error) {
        return { error: error instanceof Error ? error : new Error(String(error)) }
      }

      static getDerivedStateFromProps(props, state) {
        if (state.resetKey === props.resetKey) return null
        return { error: null, resetKey: props.resetKey }
      }

      componentDidCatch(error, info) {
        console.error('[dsh-followup] panel render failed:', error, info && info.componentStack)
      }

      retry() {
        this.setState({ error: null })
      }

      render() {
        if (this.state.error === null) return this.props.children
        return h('div', { role: 'alert', style: S.crash },
          h('div', null, TXT.panelCrash + this.state.error.message),
          h('div', { style: { color: C.text2 } }, TXT.panelCrashHint),
          h('div', null, h(Btn, { onClick: this.retry }, TXT.retryPanel)),
        )
      }
    }

    // ── Catalog fetch (one shared promise per page) ─────────────────────────
    let catalogPromise = null
    function loadCatalog() {
      if (catalogPromise === null) {
        catalogPromise = fetch('/followup/api/catalog', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        }).then(async (response) => {
          let data = null
          try { data = await response.json() } catch { /* non-JSON */ }
          if (!response.ok || !data || data.ok !== true) {
            const message = data && data.error && typeof data.error.message === 'string'
              ? data.error.message
              : 'HTTP ' + String(response.status)
            throw new Error(message)
          }
          return data.value || {}
        })
        catalogPromise.catch(() => { catalogPromise = null })
      }
      return catalogPromise
    }

    // ── The panel ───────────────────────────────────────────────────────────
    function Panel(props) {
      const { sessionId, params, revision, visible, opener, readMainModel } = props

      const [threads, setThreads] = useState(() => loadThreads(sessionId))
      const threadsRef = useRef(threads)
      const [activeId, setActiveId] = useState(() => {
        const list = loadThreads(sessionId)
        return list.length ? pickLatestThreadId(list) : null
      })
      const [historyOpen, setHistoryOpen] = useState(false)
      const [composer, setComposer] = useState('')
      const [inFlight, setInFlight] = useState(null)
      const flightRef = useRef(null)
      const [catalog, setCatalog] = useState({ status: 'loading', groups: [], default: null, error: null, failures: [] })
      const [menu, setMenu] = useState(null)
      const [notice, setNotice] = useState('')
      const processedRef = useRef(new Set())
      const messagesRef = useRef(null)
      const composerRef = useRef(null)
      const menuRef = useRef(null)
      const mountedRef = useRef(true)
      const noticeTimerRef = useRef(null)

      const flatModels = useMemo(() => flattenCatalog(catalog.groups), [catalog.groups])
      const mainModel = useMemo(() => {
        try { return readMainModel(sessionId) } catch { return null }
      }, [readMainModel, sessionId])

      const catalogRef = useRef(catalog)
      catalogRef.current = catalog
      const flatModelsRef = useRef(flatModels)
      flatModelsRef.current = flatModels
      const mainModelRef = useRef(mainModel)
      mainModelRef.current = mainModel

      const active = useMemo(() => threads.find(t => t.id === activeId) || null, [threads, activeId])
      const activeMessages = active ? active.messages : []
      const lastMessage = activeMessages.length ? activeMessages[activeMessages.length - 1] : null

      function showNotice(text) {
        setNotice(text)
        if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
        noticeTimerRef.current = setTimeout(() => {
          if (mountedRef.current) setNotice('')
        }, 3200)
      }

      function modelSelectionForDefault() {
        const flat = flatModelsRef.current || []
        const cat = catalogRef.current
        const main = mainModelRef.current
        const candidates = []
        if (main) candidates.push(main)
        if (cat && cat.default) candidates.push(cat.default)
        for (const candidate of candidates) {
          if (!candidate || typeof candidate.provider !== 'string' || typeof candidate.model !== 'string') continue
          const item = flat.find(x => x.provider === candidate.provider && x.model.id === candidate.model)
          if (!item) continue
          const effort = pickEffortFor(item.model, candidate.reasoningEffort)
          return { provider: candidate.provider, model: candidate.model, ...(effort ? { reasoningEffort: effort } : {}) }
        }
        if (main && typeof main.provider === 'string' && main.provider && typeof main.model === 'string' && main.model) {
          return { provider: main.provider, model: main.model, ...(main.reasoningEffort ? { reasoningEffort: main.reasoningEffort } : {}) }
        }
        if (flat.length > 0) {
          const item = flat[0]
          const effort = pickEffortFor(item.model, undefined)
          return { provider: item.provider, model: item.model.id, ...(effort ? { reasoningEffort: effort } : {}) }
        }
        if (cat && cat.default && cat.default.provider && cat.default.model) return { ...cat.default }
        return { provider: '', model: '' }
      }

      function resolveModelForSend(thread) {
        const model = thread && thread.model
        if (model && typeof model.provider === 'string' && model.provider && typeof model.model === 'string' && model.model) {
          return { provider: model.provider, model: model.model, ...(model.reasoningEffort ? { reasoningEffort: model.reasoningEffort } : {}) }
        }
        return modelSelectionForDefault()
      }

      function mutateThreads(fn) {
        const prev = threadsRef.current
        let next
        try {
          next = fn(prev)
        } catch (error) {
          console.warn('[dsh-followup] thread update failed:', error)
          return
        }
        if (!Array.isArray(next) || next === prev) return
        threadsRef.current = next
        setThreads(next)
        saveThreads(sessionId, next)
      }

      function makeThread(quote, parentThreadId, requestId, model) {
        const now = Date.now()
        return {
          id: uid(),
          sessionId,
          parentThreadId: parentThreadId || null,
          requestId: requestId || null,
          quote: clipText(quote || '', MAX_QUOTE_CHARS),
          model: model || modelSelectionForDefault(),
          messages: [],
          createdAt: now,
          updatedAt: now,
        }
      }

      function ancestorChainOf(thread) {
        const byId = new Map(threadsRef.current.map(t => [t.id, t]))
        const chain = []
        const seen = new Set([thread.id])
        let current = thread
        while (current && current.parentThreadId && chain.length < 8) {
          const parent = byId.get(current.parentThreadId)
          if (!parent || seen.has(parent.id)) break
          seen.add(parent.id)
          chain.unshift({ quote: parent.quote || '', messages: pickHistory(parent.messages) })
          current = parent
        }
        return chain
      }

      // Catalog load once.
      useEffect(() => {
        let alive = true
        loadCatalog().then((value) => {
          if (!alive) return
          setCatalog({
            status: 'ready',
            groups: Array.isArray(value.groups) ? value.groups : [],
            default: value.default || null,
            error: null,
            failures: Array.isArray(value.failures) ? value.failures : [],
          })
        }).catch((error) => {
          if (!alive) return
          setCatalog({ status: 'error', groups: [], default: null, error: messageOf(error), failures: [] })
        })
        return () => { alive = false }
      }, [])

      // Fill models for threads created before the catalog arrived.
      useEffect(() => {
        if (catalog.status !== 'ready') return
        mutateThreads(prev => {
          let changed = false
          const fallback = modelSelectionForDefault()
          const next = prev.map((thread) => {
            if (thread.model && thread.model.provider && thread.model.model) return thread
            changed = true
            return { ...thread, model: { ...fallback } }
          })
          return changed ? next : prev
        })
      }, [catalog.status, flatModels])

      // Unmount: abort an in-flight request.
      useEffect(() => {
        mountedRef.current = true
        return () => {
          mountedRef.current = false
          if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
          const flight = flightRef.current
          if (flight && flight.controller) {
            try { flight.controller.abort() } catch { /* ignore */ }
          }
          flightRef.current = null
        }
      }, [])

      // A new 「追问」 request arrives through navigation.params.
      useEffect(() => {
        const payload = params !== null && typeof params === 'object' ? params : null
        if (!payload) return
        const quote = typeof payload.quote === 'string' ? payload.quote : ''
        if (quote.trim() === '') return
        const requestId = typeof payload.requestId === 'string' && payload.requestId !== ''
          ? payload.requestId
          : 'rev:' + String(revision) + ':' + quote.slice(0, 80)
        if (processedRef.current.has(requestId)) return
        processedRef.current.add(requestId)
        const existing = threadsRef.current.find(t => t.requestId === requestId)
        if (existing) {
          setActiveId(existing.id)
          setHistoryOpen(false)
          return
        }
        const thread = makeThread(quote, null, requestId)
        mutateThreads(prev => limitThreads([...prev, thread]))
        setActiveId(thread.id)
        setHistoryOpen(false)
        requestAnimationFrame(() => {
          try { if (composerRef.current) composerRef.current.focus() } catch { /* ignore */ }
        })
      }, [params, revision])

      // Auto scroll the transcript on new content.
      useEffect(() => {
        const el = messagesRef.current
        if (el) el.scrollTop = el.scrollHeight
      }, [activeId, activeMessages.length, lastMessage ? (lastMessage.text || '').length : 0, visible])

      // Close the nested context menu on outside interaction / Escape / scroll.
      useEffect(() => {
        if (!menu) return undefined
        const onPointerDown = (event) => {
          if (menuRef.current && event.target && menuRef.current.contains(event.target)) return
          setMenu(null)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setMenu(null)
        }
        const onScroll = () => setMenu(null)
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('scroll', onScroll, true)
        window.addEventListener('resize', onScroll)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
          window.removeEventListener('scroll', onScroll, true)
          window.removeEventListener('resize', onScroll)
        }
      }, [menu])

      // ── Thread actions ────────────────────────────────────────────────────
      function deleteThread(threadId) {
        const ids = new Set([threadId])
        let changed = true
        while (changed) {
          changed = false
          for (const thread of threadsRef.current) {
            if (thread.parentThreadId && ids.has(thread.parentThreadId) && !ids.has(thread.id)) {
              ids.add(thread.id)
              changed = true
            }
          }
        }
        const flight = flightRef.current
        if (flight && ids.has(flight.threadId)) {
          try { flight.controller.abort() } catch { /* ignore */ }
        }
        mutateThreads(prev => prev.filter(t => !ids.has(t.id)))
        if (activeId && ids.has(activeId)) {
          const remaining = threadsRef.current
          setActiveId(remaining.length ? pickLatestThreadId(remaining) : null)
        }
        if (menu && menu.threadId && ids.has(menu.threadId)) setMenu(null)
      }

      function followQuote(parentThreadId, rawText) {
        const quote = clipText(String(rawText || ''), MAX_QUOTE_CHARS)
        if (quote.trim() === '') return
        const parent = threadsRef.current.find(t => t.id === parentThreadId)
        const baseModel = parent && parent.model && parent.model.provider && parent.model.model
          ? { ...parent.model }
          : modelSelectionForDefault()
        const thread = makeThread(quote, parent ? parent.id : null, null, baseModel)
        mutateThreads(prev => limitThreads([...prev, thread]))
        setActiveId(thread.id)
        setHistoryOpen(false)
        setMenu(null)
        setComposer('')
        try { window.getSelection()?.removeAllRanges() } catch { /* ignore */ }
        requestAnimationFrame(() => {
          try { if (composerRef.current) composerRef.current.focus() } catch { /* ignore */ }
        })
      }

      async function sendQuestion(threadId, rawQuestion) {
        const question = String(rawQuestion == null ? '' : rawQuestion).trim()
        if (!question) return
        if (flightRef.current) { showNotice(TXT.busy); return }
        const thread = threadsRef.current.find(t => t.id === threadId)
        if (!thread) return
        const model = resolveModelForSend(thread)
        if (!model.provider || !model.model) { showNotice(TXT.modelUnavailable); return }
        const ancestors = ancestorChainOf(thread)
        const history = pickHistory(thread.messages)
        const controller = new AbortController()
        flightRef.current = { threadId, controller }
        setInFlight({ threadId })
        setNotice('')

        const userMsg = { role: 'user', text: question, createdAt: Date.now() }
        const assistantMsg = { role: 'assistant', text: '', status: 'streaming', modelUsed: { ...model }, createdAt: Date.now() }
        mutateThreads(prev => prev.map(t => t.id === threadId
          ? { ...t, model, messages: [...t.messages, userMsg, assistantMsg], updatedAt: Date.now() }
          : t))

        const settle = (status, errorMessage) => {
          mutateThreads(prev => prev.map((t) => {
            if (t.id !== threadId) return t
            const messages = t.messages.slice()
            for (let i = messages.length - 1; i >= 0; i -= 1) {
              if (messages[i].role === 'assistant' && messages[i].status === 'streaming') {
                messages[i] = {
                  ...messages[i], status,
                  ...(errorMessage ? { error: errorMessage } : {}),
                  finishedAt: Date.now(),
                }
                break
              }
            }
            return { ...t, messages, updatedAt: Date.now() }
          }))
        }

        const append = (text) => {
          mutateThreads(prev => prev.map((t) => {
            if (t.id !== threadId) return t
            const messages = t.messages.slice()
            for (let i = messages.length - 1; i >= 0; i -= 1) {
              if (messages[i].role === 'assistant' && messages[i].status === 'streaming') {
                messages[i] = { ...messages[i], text: (messages[i].text || '') + text }
                break
              }
            }
            return { ...t, messages, updatedAt: Date.now() }
          }))
        }

        let terminal = false
        const handleLine = (line) => {
          if (terminal) return
          let event
          try { event = JSON.parse(line) } catch { return }
          if (!event || typeof event !== 'object') return
          if (event.type === 'delta' && typeof event.text === 'string' && event.text !== '') {
            append(event.text)
          } else if (event.type === 'done') {
            terminal = true
            settle('done')
          } else if (event.type === 'aborted') {
            terminal = true
            settle('stopped')
          } else if (event.type === 'error') {
            terminal = true
            settle('error', typeof event.message === 'string' && event.message !== '' ? event.message : TXT.error)
          }
        }

        try {
          const response = await fetch('/followup/api/ask', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              sessionId,
              quote: thread.quote || '',
              question,
              model,
              history,
              ancestorThreads: ancestors,
              locale: LANG_CODE,
            }),
            signal: controller.signal,
          })
          if (!response.ok) {
            let message = 'HTTP ' + String(response.status)
            try {
              const data = await response.json()
              if (data && data.error && typeof data.error.message === 'string' && data.error.message) message = data.error.message
            } catch { /* keep HTTP status */ }
            throw new Error(message)
          }
          if (!response.body || typeof response.body.getReader !== 'function') {
            const text = await response.text()
            for (const line of text.split('\n')) {
              const trimmed = line.trim()
              if (trimmed) handleLine(trimmed)
            }
          } else {
            const reader = response.body.getReader()
            const decoder = new TextDecoder()
            let buffer = ''
            for (;;) {
              const chunk = await reader.read()
              if (chunk.done) break
              buffer += decoder.decode(chunk.value, { stream: true })
              let index
              while ((index = buffer.indexOf('\n')) >= 0) {
                const line = buffer.slice(0, index).trim()
                buffer = buffer.slice(index + 1)
                if (line) handleLine(line)
              }
            }
            buffer += decoder.decode()
            if (buffer.trim()) handleLine(buffer.trim())
          }
          if (!terminal) {
            if (controller.signal.aborted) settle('stopped')
            else settle('error', TXT.streamInterrupted)
          }
        } catch (error) {
          if (terminal) { /* already settled */ }
          else if (controller.signal.aborted || (error && error.name === 'AbortError')) settle('stopped')
          else settle('error', messageOf(error))
        } finally {
          if (flightRef.current && flightRef.current.controller === controller) {
            flightRef.current = null
            if (mountedRef.current) setInFlight(null)
          }
        }
      }

      function stopStream() {
        const flight = flightRef.current
        if (!flight) return
        try { flight.controller.abort() } catch { /* ignore */ }
      }

      function submit() {
        if (!active) return
        const text = composer.trim()
        if (!text) return
        if (flightRef.current) { showNotice(TXT.busy); return }
        const thread = threadsRef.current.find(t => t.id === active.id)
        if (!thread) return
        const model = resolveModelForSend(thread)
        if (!model.provider || !model.model) { showNotice(TXT.modelUnavailable); return }
        setComposer('')
        sendQuestion(thread.id, text)
      }

      function retryThread(threadId) {
        const thread = threadsRef.current.find(t => t.id === threadId)
        if (!thread || flightRef.current) return
        const messages = thread.messages.slice()
        const last = messages[messages.length - 1]
        if (!last || last.role !== 'assistant' || (last.status !== 'error' && last.status !== 'stopped')) return
        messages.pop()
        let userIndex = -1
        for (let i = messages.length - 1; i >= 0; i -= 1) {
          if (messages[i].role === 'user') { userIndex = i; break }
        }
        if (userIndex < 0) return
        const model = resolveModelForSend(thread)
        if (!model.provider || !model.model) { showNotice(TXT.modelUnavailable); return }
        const question = messages[userIndex].text
        messages.splice(userIndex, 1)
        mutateThreads(prev => prev.map(t => t.id === threadId ? { ...t, messages } : t))
        sendQuestion(threadId, question)
      }

      function selectModel(threadId, key) {
        const item = flatModelsRef.current.find(x => x.key === key)
        if (!item) return
        const effort = pickEffortFor(item.model, undefined)
        mutateThreads(prev => prev.map(t => t.id === threadId
          ? { ...t, model: { provider: item.provider, model: item.model.id, ...(effort ? { reasoningEffort: effort } : {}) } }
          : t))
      }

      function selectEffort(threadId, value) {
        const thread = threadsRef.current.find(t => t.id === threadId)
        if (!thread) return
        const nextModel = { provider: thread.model.provider, model: thread.model.model }
        if (value) nextModel.reasoningEffort = value
        mutateThreads(prev => prev.map(t => t.id === threadId ? { ...t, model: nextModel } : t))
      }

      function onComposerKey(event) {
        if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
        if (event.nativeEvent && event.nativeEvent.isComposing) return
        if (event.keyCode === 229) return
        event.preventDefault()
        submit()
      }

      function handleMessagesContextMenu(event) {
        if (!active) return
        const container = messagesRef.current
        if (!container) return
        const selection = typeof window.getSelection === 'function' ? window.getSelection() : null
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return
        const text = selection.toString()
        if (!text || !text.trim()) return
        const anchorEl = nodeElement(selection.anchorNode)
        const focusEl = nodeElement(selection.focusNode)
        if (!anchorEl || !focusEl || !container.contains(anchorEl) || !container.contains(focusEl)) return
        const anchorMsg = typeof anchorEl.closest === 'function' ? anchorEl.closest('[data-fu-msg]') : null
        const focusMsg = typeof focusEl.closest === 'function' ? focusEl.closest('[data-fu-msg]') : null
        if (!anchorMsg || !focusMsg || anchorMsg !== focusMsg) return
        event.preventDefault()
        event.stopPropagation()
        setMenu({
          x: event.clientX,
          y: event.clientY,
          text: clipText(text, MAX_QUOTE_CHARS),
          threadId: active.id,
        })
      }

      // ── Rendering ─────────────────────────────────────────────────────────
      const rows = historyOpen ? buildThreadTree(threads) : []
      const parentThread = active && active.parentThreadId ? threads.find(t => t.id === active.parentThreadId) : null
      const streamingHere = !!(inFlight && active && inFlight.threadId === active.id)
      const busy = !!inFlight
      const currentKey = active && active.model && active.model.provider
        ? active.model.provider + '\u0001' + active.model.model
        : ''
      const currentModelItem = active ? flatModels.find(x => x.key === currentKey) || null : null
      const efforts = currentModelItem && currentModelItem.model.reasoning && Array.isArray(currentModelItem.model.reasoning.efforts)
        ? currentModelItem.model.reasoning.efforts
        : []
      const modelIssue = catalog.status === 'error'
        ? catalog.error
        : catalog.status === 'ready' && flatModels.length === 0 && catalog.failures.length > 0
          ? catalog.failures.map(f => f.message || f.name || 'error').join('; ')
          : ''

      const historyRows = rows.map(row => h('div', { key: row.thread.id, style: { ...S.historyRow, paddingLeft: 2 + row.depth * 12 } },
        h('button', {
          type: 'button',
          title: row.thread.quote || '',
          onClick: () => { setActiveId(row.thread.id); setHistoryOpen(false); setMenu(null) },
          style: {
            flex: 1, minWidth: 0, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            border: '1px solid ' + (row.thread.id === activeId ? C.border2 : 'transparent'),
            background: row.thread.id === activeId ? C.layer2 : 'transparent', color: C.text,
            borderRadius: 6, padding: '4px 6px', cursor: 'pointer', font: 'inherit', fontSize: 12,
          },
        }, (row.depth > 0 ? '↳ ' : '') + threadLabel(row.thread)),
        h(Btn, { onClick: () => deleteThread(row.thread.id), title: TXT.deleteTip, style: { padding: '1px 6px', fontSize: 11 } }, '×'),
      ))

      const messageNodes = active ? active.messages.map((message, index) => {
        const isAssistant = message.role === 'assistant'
        const isLast = index === active.messages.length - 1
        const text = message.text || (message.status === 'streaming' ? '…' : TXT.emptyAnswer)
        const streaming = isAssistant && message.status === 'streaming'
        const meta = isAssistant ? modelMetaOf(message.modelUsed, flatModels) : ''
        const statusLabel = streaming
          ? TXT.streaming
          : message.status === 'stopped' ? TXT.stopped : ''
        return h('div', { key: String(message.createdAt || 0) + ':' + String(index), 'data-fu-msg': String(index), style: S.msg },
          h('div', { style: S.msgRole }, isAssistant ? TXT.assistant : TXT.you),
          h('div', { style: isAssistant ? S.msgAssistant : S.msgUser }, text),
          isAssistant
            ? h('div', { style: S.meta },
                meta,
                statusLabel ? (meta ? ' · ' : '') + statusLabel : '',
                (message.status === 'error' && isLast)
                  ? h('div', null,
                      h('div', { style: S.error }, message.error || TXT.error),
                      h(Btn, { onClick: () => retryThread(active.id), style: { marginTop: 4, padding: '2px 8px', fontSize: 12 } }, TXT.retry))
                  : null,
                (message.status === 'stopped' && isLast && message.text && message.text.trim() !== '')
                  ? h('div', null, h(Btn, { onClick: () => retryThread(active.id), style: { marginTop: 4, padding: '2px 8px', fontSize: 12 } }, TXT.retry))
                  : null)
            : null,
        )
      }) : null

      const modelOptions = []
      if (currentKey && !currentModelItem) {
        const label = (active.model.provider || '?') + ' / ' + (active.model.model || '?') + TXT.staleModel
        modelOptions.push(h('option', { key: currentKey, value: currentKey }, label))
      }
      if (catalog.status === 'loading' && flatModels.length === 0) {
        modelOptions.push(h('option', { key: '__loading__', value: '' }, TXT.loadingModels))
      }
      for (const group of catalog.groups) {
        if (!group || !Array.isArray(group.models)) continue
        const items = flatModels.filter(x => x.groupId === group.id)
        if (items.length === 0) continue
        modelOptions.push(h('optgroup', { key: 'group:' + group.id, label: group.name || group.id },
          items.map(item => h('option', { key: item.key, value: item.key }, item.model.name || item.model.id)),
        ))
      }
      if (flatModels.length === 0 && catalog.status !== 'loading') {
        modelOptions.push(h('option', { key: '__none__', value: '' }, TXT.noModels))
      }
      const modelSelectValue = currentKey || ''

      const effortOptions = [h('option', { key: '__default__', value: '' }, TXT.effortDefault)]
      for (const effort of efforts) {
        effortOptions.push(h('option', { key: effort.id, value: effort.id }, effort.name || effort.id))
      }
      if (efforts.length === 0) {
        effortOptions.push(h('option', { key: '__none__', value: '__none__' }, currentModelItem ? TXT.effortNone : TXT.effortUnsupported))
      }
      const effortValue = efforts.length === 0
        ? '__none__'
        : (active && active.model && active.model.reasoningEffort && efforts.some(e => e.id === active.model.reasoningEffort)
            ? active.model.reasoningEffort : '')

      const menuNode = menu ? (() => {
        const width = 150
        const height = 44
        const left = Math.max(8, Math.min(menu.x, (window.innerWidth || 1200) - width - 8))
        const top = Math.max(8, Math.min(menu.y, (window.innerHeight || 800) - height - 8))
        return h('div', {
          ref: menuRef,
          style: {
            position: 'fixed', left, top, zIndex: 2147483000, display: 'flex', alignItems: 'center', gap: 2,
            padding: 2, borderRadius: 8, background: C.overlay, border: '1px solid ' + C.border2,
            boxShadow: '0 4px 16px rgba(0,0,0,0.2)',
          },
        },
          h(Btn, {
            primary: true,
            onPointerDown: (e) => { e.preventDefault() },
            onClick: () => followQuote(menu.threadId, menu.text),
            style: { padding: '3px 10px' },
          }, TXT.ask),
          h(Btn, {
            onPointerDown: (e) => { e.preventDefault() },
            onClick: () => {
              copyText(menu.text).then((ok) => {
                setMenu(null)
                showNotice(ok ? TXT.copied : TXT.copyFailed)
              })
            },
            style: { padding: '3px 10px' },
          }, TXT.copy),
        )
      })() : null

      return h('div', { style: S.root, 'data-dsh-followup': '' },
        h('div', { style: S.header },
          h('div', { style: S.title }, TXT.tabTitle),
          h(Btn, { onClick: () => setHistoryOpen(v => !v), title: TXT.history }, TXT.history + ' (' + String(threads.length) + ')'),
        ),
        historyOpen
          ? h('div', { style: S.history },
              historyRows.length > 0 ? historyRows : h('div', { style: S.hint }, TXT.emptyThreads))
          : null,
        !active
          ? h('div', { style: S.welcome },
              h('div', null, TXT.newHint),
              modelIssue ? h('div', { style: { color: C.warn, fontSize: 12 } }, TXT.modelLoadFailed + modelIssue) : null,
            )
          : h('div', { style: S.threadWrap },
              h('div', { style: S.threadHead },
                parentThread
                  ? h('div', { style: { marginBottom: 4 } },
                      h(Btn, { onClick: () => { setActiveId(parentThread.id); setMenu(null) } }, '↑ ' + TXT.parent))
                  : null,
                h('div', { style: S.quote },
                  h('div', { style: S.quoteLabel }, TXT.quote),
                  h('div', { style: S.quoteText }, active.quote || '—'),
                ),
              ),
              h('div', { style: S.modelRow },
                h('span', { style: S.smallLabel }, TXT.model),
                h('select', {
                  value: modelSelectValue,
                  disabled: busy || catalog.status === 'loading' && flatModels.length === 0,
                  onChange: (event) => selectModel(active.id, event.target.value),
                  style: { ...S.select, flex: '1 1 140px' },
                  title: TXT.model,
                }, modelOptions),
                h('span', { style: S.smallLabel }, TXT.effort),
                h('select', {
                  value: effortValue,
                  disabled: busy || efforts.length === 0,
                  onChange: (event) => selectEffort(active.id, event.target.value === '__none__' ? '' : event.target.value),
                  style: { ...S.select, flex: '0 1 110px' },
                  title: efforts.length === 0 ? TXT.effortUnsupported : TXT.effort,
                }, effortOptions),
                modelIssue ? h('div', { style: { width: '100%', color: C.warn, fontSize: 12 } }, TXT.modelLoadFailed + modelIssue) : null,
              ),
              h('div', { ref: messagesRef, style: S.messages, onContextMenu: handleMessagesContextMenu },
                active.messages.length > 0
                  ? messageNodes
                  : h('div', { style: S.hint }, TXT.newHint),
              ),
              notice ? h('div', { style: S.notice }, notice) : null,
              h('div', { style: S.composerRow },
                h('textarea', {
                  ref: composerRef,
                  value: composer,
                  rows: 2,
                  placeholder: TXT.inputPlaceholder,
                  onChange: (event) => setComposer(event.target.value),
                  onKeyDown: onComposerKey,
                  style: S.textarea,
                }),
                streamingHere
                  ? h(Btn, { onClick: stopStream, style: S.sendBtn }, TXT.stop)
                  : h(Btn, { primary: true, disabled: busy, onClick: submit, style: S.sendBtn }, TXT.send),
              ),
            ),
        menuNode,
      )
    }

    // ── Plugin activation ───────────────────────────────────────────────────
    function apply(ctx) {
      console.info('[dsh-followup] client applied')
      ctx.inject(['slots', 'uiConversation'], (c) => {
        const slots = c.get('slots')
        const uiConversation = c.get('uiConversation')
        if (!slots || typeof slots.register !== 'function' || !uiConversation || !uiConversation.interactions) {
          console.warn('[dsh-followup] slotted UI services unavailable; client plugin inactive')
          return
        }

        let services = null
        let settled = false

        const readMainModel = (sessionId) => {
          try {
            const sessions = c.get('sessions')
            if (!sessions || typeof sessions.scope !== 'function') return null
            const scoped = sessions.scope(sessionId)
            if (!scoped) return null
            const session = typeof sessions.sessionOf === 'function' ? sessions.sessionOf(scoped) : null
            const face = session && session.projections && typeof session.projections.faceOf === 'function'
              ? session.projections.faceOf('modelSelection')
              : null
            const value = face && typeof face.getSnapshot === 'function' ? face.getSnapshot() : null
            if (!value || typeof value !== 'object') return null
            for (const candidate of [value.next, value.lastUsed]) {
              if (candidate && typeof candidate === 'object'
                && typeof candidate.provider === 'string' && typeof candidate.model === 'string') {
                return {
                  provider: candidate.provider,
                  model: candidate.model,
                  ...(typeof candidate.reasoningEffort === 'string' && candidate.reasoningEffort !== ''
                    ? { reasoningEffort: candidate.reasoningEffort }
                    : {}),
                }
              }
            }
            return null
          } catch {
            return null
          }
        }

        const opener = {
          open(sessionId, rawText) {
            if (typeof rawText !== 'string' || rawText.trim() === '') return
            const mounted = services
            if (mounted === null) {
              console.warn('[dsh-followup] the right sidebar is unavailable; cannot open the follow-up panel')
              return
            }
            const params = { requestId: uid(), quote: clipText(rawText, MAX_QUOTE_CHARS) }
            try {
              mounted.sidebar.openTab(TAB_KIND, { params })
            } catch (error) {
              console.warn('[dsh-followup] opening the follow-up panel failed:', error)
            }
          },
        }

        function Surface(props) {
          const [copied, setCopied] = useState(false)
          const [failed, setFailed] = useState(false)
          const keepSelection = (event) => { if (event && event.preventDefault) event.preventDefault() }
          const onAsk = () => {
            const text = safeReadText(props)
            if (text === null || !text.trim()) return
            try { if (typeof props.clearSelection === 'function') props.clearSelection() } catch { /* ignore */ }
            try { if (typeof props.dismiss === 'function') props.dismiss() } catch { /* ignore */ }
            opener.open(props.sessionId, text)
          }
          const onCopy = () => {
            const text = safeReadText(props)
            if (text === null || !text.trim()) return
            copyText(text).then((ok) => {
              if (ok) {
                setCopied(true)
                setTimeout(() => { try { if (typeof props.dismiss === 'function') props.dismiss() } catch { /* ignore */ } }, 350)
              } else {
                setFailed(true)
              }
            })
          }
          return h('div', {
            style: {
              display: 'inline-flex', alignItems: 'center', gap: 2, padding: 2, borderRadius: 8,
              background: C.overlay, border: '1px solid ' + C.border2,
              boxShadow: '0 4px 16px rgba(0,0,0,0.18)', color: C.text, fontSize: 12, lineHeight: 1.4,
            },
          },
            h(Btn, { primary: true, onPointerDown: keepSelection, onClick: onAsk, style: { padding: '3px 10px' } }, TXT.ask),
            h(Btn, { onPointerDown: keepSelection, onClick: onCopy, style: { padding: '3px 10px' } },
              copied ? TXT.copied : failed ? TXT.copyFailed : TXT.copy),
          )
        }

        function Body(props) {
          let info
          try {
            info = props.useTabInfo()
          } catch (error) {
            console.warn('[dsh-followup] the right column handed this tab no committed record yet:', error)
            info = { tab: { id: '', visible: false, navigation: {} } }
          }
          const tab = info && info.tab ? info.tab : {}
          const navigation = tab.navigation || {}
          const resetKey = String(props.sessionId || '') + ':' + String(tab.id || '')
          return h(PanelBoundary, { resetKey },
            h(Panel, {
              sessionId: props.sessionId,
              params: navigation.params,
              revision: navigation.revision || 0,
              visible: tab.visible !== false,
              opener,
              readMainModel,
            }))
        }

        function TabTitle() {
          return h('span', { style: { whiteSpace: 'nowrap' } }, TXT.tabTitle)
        }

        // Native chat entry: contextmenu on a selection inside a chat message.
        c.effect(() => uiConversation.interactions.register({
          id: INTERACTION_ID,
          onInteraction(request) {
            if (!request || request.trigger !== 'contextmenu' || !request.hasSelection) return
            const text = safeReadText(request)
            if (text === null || !text.trim()) return
            try { request.preventDefault() } catch { /* ignore */ }
            try { request.open() } catch (error) { console.warn('[dsh-followup] could not open the text surface:', error) }
          },
        }), 'dsh-followup: selection interaction')

        // The keyed slot that renders our 「追问 / 复制」 surface.
        c.effect(() => slots.inject('conversation.chat.text-interaction', () => slots.register({
          name: 'conversation.chat.text-interaction',
          key: INTERACTION_ID,
        }, Surface)), 'dsh-followup: text interaction surface')

        // Right sidebar registration (probed, never injected).
        const installSidebar = () => {
          if (settled) return
          const tabs = c.get('sidebarRightTabs')
          const sidebar = c.get('sidebarRight')
          const slotsSvc = c.get('slots')
          const found = tabs && sidebar && slotsSvc
            && typeof tabs.register === 'function' && typeof sidebar.openTab === 'function'
            && typeof slotsSvc.register === 'function' && typeof slotsSvc.inject === 'function'
            ? { tabs, sidebar, slots: slotsSvc }
            : null
          if (found === null) return
          settled = true
          services = found
          const disposers = []
          try {
            disposers.push(found.tabs.register({
              id: TAB_ID,
              kind: TAB_KIND,
              priority: 'extension',
              title: () => TXT.tabTitle,
              guide: [{
                id: 'followup',
                order: 65,
                title: () => TXT.tabTitle,
                description: () => TXT.tabDesc,
              }],
            }))
            disposers.push(found.slots.inject('sidebar.right.pane.tab', () => found.slots.register({
              name: 'sidebar.right.pane.tab',
              key: TAB_ID,
            }, Body)))
            disposers.push(found.slots.inject('sidebar.right.pane.tab.title', () => found.slots.register({
              name: 'sidebar.right.pane.tab.title',
              key: TAB_ID,
            }, TabTitle)))
            console.info('[dsh-followup] registered the right-sidebar follow-up tab')
          } catch (error) {
            console.warn('[dsh-followup] right-sidebar registration failed:', error)
            for (const dispose of disposers) {
              try { if (typeof dispose === 'function') dispose() } catch { /* ignore */ }
            }
            services = null
            settled = false
            return
          }
          c.effect(() => () => {
            for (const dispose of disposers.slice().reverse()) {
              try { if (typeof dispose === 'function') dispose() } catch { /* ignore */ }
            }
            if (services === found) services = null
            settled = false
          }, 'dsh-followup: sidebar tab registrations')
        }

        c.effect(() => {
          const off = c.on('internal/service', () => { installSidebar() })
          installSidebar()
          return off
        }, 'dsh-followup: sidebar service watch')
      })
    }

    return { name: 'dsh-followup', inject: [], apply }
  },
})
