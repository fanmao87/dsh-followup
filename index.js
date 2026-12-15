/**
 * dsh-followup host half.
 *
 * A small, dependency-free web API mounted under /followup/api:
 *  - POST /followup/api/catalog  → providers, models, reasoning efforts, context windows
 *  - POST /followup/api/ask      → NDJSON stream of a follow-up answer
 *
 * The ask route reads the main session's current model surface through
 * `ctx.sessionQuery.readSurface`, never writes a session event and never opens
 * a session. The answer is a plain `ctx.llm.stream` call without a sessionId
 * (so DSH's session-bound LLM hooks cannot attach it to the main log).
 */
export const name = 'dsh-followup'

/** Services the host half needs: the webserver route, the surface reader, llm, and the loader for trusted hosts. */
export const inject = ['webServer', 'sessionQuery', 'llm', 'loader']

const API_PREFIX = '/followup/api'
const MAX_BODY_BYTES = 1 << 20
const MAX_OUTPUT_TOKENS = 2048

// ────────────────────────────────────────────────────────────────────────────
// Errors & wire helpers
// ────────────────────────────────────────────────────────────────────────────

class ApiError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.code = code
    this.status = status
  }
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

async function readJsonBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
    total += buffer.length
    if (total > MAX_BODY_BYTES) throw new ApiError('bad-request', 'request body too large')
    chunks.push(buffer)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.trim() === '') return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new ApiError('bad-request', 'request body is not valid JSON')
  }
}

function writeJson(res, status, body) {
  if (res.writableEnded || res.destroyed) return
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(payload)
}

function writeOk(res, value) {
  writeJson(res, 200, { ok: true, value })
}

function writeError(res, error) {
  if (res.headersSent) {
    try { res.end() } catch { /* response already gone */ }
    return
  }
  if (error instanceof ApiError) {
    writeJson(res, error.status, { ok: false, error: { code: error.code, message: error.message } })
    return
  }
  writeJson(res, 500, { ok: false, error: { code: 'internal', message: messageOf(error) } })
}

function requireString(payload, key) {
  const record = payload !== null && typeof payload === 'object' ? payload : {}
  const value = record[key]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ApiError('bad-request', `missing or invalid "${key}"`)
  }
  return value
}

// ────────────────────────────────────────────────────────────────────────────
// Browser-trust fence (same rules as DSH's /api gateway and dsh-sidebar-qa)
// ────────────────────────────────────────────────────────────────────────────

function header(headers, name) {
  const value = headers[name]
  return typeof value === 'string' ? value : undefined
}

function parseAuthority(authority, scheme = 'http:') {
  try {
    return new URL(`${scheme}//${authority}`)
  } catch {
    return undefined
  }
}

function canonicalAuthority(entry, entryUrl) {
  const port = entryUrl.port !== ''
    ? entryUrl.port
    : new URL(`${entryUrl.protocol === 'http:' ? 'https:' : 'http:'}//${entry}`).port
  return port === '' ? entryUrl.hostname : `${entryUrl.hostname}:${port}`
}

function isTrustedAuthority(hostUrl, trustedHosts, protocol) {
  return trustedHosts.some((entry) => {
    const entryUrl = parseAuthority(entry, protocol)
    if (entryUrl === undefined) return false
    return canonicalAuthority(entry, entryUrl) === entryUrl.hostname
      ? entryUrl.hostname === hostUrl.hostname
      : entryUrl.host === hostUrl.host
  })
}

function isLoopbackHostname(hostname) {
  if (hostname === 'localhost' || hostname === '[::1]') return true
  const parts = hostname.split('.')
  return parts.length === 4
    && parts[0] === '127'
    && parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

function isBindAddressAuthority(hostUrl, bindHost) {
  if (bindHost === undefined || bindHost === '') return false
  const zoneAt = bindHost.indexOf('%')
  const address = zoneAt === -1 ? bindHost : bindHost.slice(0, zoneAt)
  const bindUrl = parseAuthority(address.includes(':') ? `[${address}]` : address)
  return bindUrl !== undefined && bindUrl.hostname === hostUrl.hostname
}

function isSameAuthorityOrigin(origin, host) {
  let originUrl
  try {
    originUrl = new URL(origin)
  } catch {
    return false
  }
  const scheme = originUrl.protocol === 'https:'
    ? 'https:'
    : originUrl.protocol === 'http:'
      ? 'http:'
      : undefined
  if (scheme === undefined) return false
  const hostUrl = parseAuthority(host, scheme)
  return hostUrl !== undefined && originUrl.host === hostUrl.host
}

function isTrustedApiRequest(request, trustedHosts, bindHost, protocol = 'http:') {
  const host = header(request.headers, 'host')
  if (host === undefined) return false
  const hostUrl = parseAuthority(host, protocol)
  if (hostUrl === undefined) return false
  if (!isLoopbackHostname(hostUrl.hostname)
    && !isTrustedAuthority(hostUrl, trustedHosts, protocol)
    && !isBindAddressAuthority(hostUrl, bindHost)) return false
  if (header(request.headers, 'sec-fetch-site') === 'cross-site') return false
  const origin = header(request.headers, 'origin')
  if (origin === undefined) return true
  return isSameAuthorityOrigin(origin, host)
}

function trustedHostsOf(ctx) {
  const strings = value => Array.isArray(value)
    ? value.filter(item => typeof item === 'string')
    : []
  const startup = ctx.get('webStartup')
  if (startup !== undefined) return strings(startup.trustedHosts)
  const runtime = ctx.get('webRuntime')
  if (runtime !== undefined) return strings(runtime.trustedHosts)
  try {
    for (const entry of ctx.loader.entries()) {
      if (entry.options.id !== 'connection') continue
      return strings(entry.options.config?.trustedHosts)
    }
  } catch { /* loader unavailable — loopback-only */ }
  return []
}

function bindHostOf(ctx) {
  try {
    return ctx.webServer.host
  } catch {
    return undefined
  }
}

function bindProtocolOf(ctx) {
  try {
    return ctx.webServer.protocol === 'https:' ? 'https:' : 'http:'
  } catch {
    return 'http:'
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Context extraction & prompt assembly
// ────────────────────────────────────────────────────────────────────────────

function textOfBlocks(blocks) {
  if (!Array.isArray(blocks)) return ''
  const parts = []
  for (const block of blocks) {
    if (block === null || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string' && block.text !== '') {
      parts.push(block.text)
    }
  }
  return parts.join('\n')
}

function textOfEvent(event) {
  if (!event || typeof event !== 'object') return ''
  if (event.type === 'user/message') {
    const data = event.data || {}
    const kind = data.source?.kind
    if (kind !== undefined && kind !== 'user') return ''
    return textOfBlocks(data.content)
  }
  if (event.type === 'assistant/message') {
    const data = event.data || {}
    return textOfBlocks(data.message?.content)
  }
  return ''
}

function extractSegments(events) {
  const segments = []
  if (!Array.isArray(events)) return segments
  for (const event of events) {
    const text = textOfEvent(event)
    if (text === '') continue
    segments.push({ role: event.type === 'user/message' ? 'user' : 'assistant', text })
  }
  return segments
}

function clipText(text, max) {
  if (typeof text !== 'string') return ''
  return text.length <= max ? text : `${text.slice(0, max)}…`
}

function estimateTokens(text) {
  if (!text) return 0
  let cjk = 0
  let other = 0
  for (const ch of text) {
    const code = ch.codePointAt(0)
    if ((code >= 0x2E80 && code <= 0x9FFF)
      || (code >= 0xF900 && code <= 0xFAFF)
      || (code >= 0xAC00 && code <= 0xD7AF)
      || (code >= 0x3000 && code <= 0x303F)
      || (code >= 0xFF00 && code <= 0xFFEF)) {
      cjk += 1
    } else {
      other += 1
    }
  }
  return Math.ceil(cjk * 1.05 + other * 0.3) + 1
}

function labelsOf(locale) {
  if (locale === 'en') {
    return {
      roleUser: 'User: ',
      roleAssistant: 'Assistant: ',
      sectionMain: '[Main conversation context (chronological, may be excerpted)]',
      mainUnavailable: '(The main session context is currently unavailable.)',
      sectionAncestor: n => `[Parent follow-up ${String(n)} (quoted text below)]`,
      sectionCurrent: '[Current follow-up thread]',
      quoteLabel: 'Quoted text:',
      historyLabel: 'Previous exchange:',
      questionLabel: '[New question]',
      none: '(empty)',
    }
  }
  return {
    roleUser: '用户：',
    roleAssistant: '助手：',
    sectionMain: '【主会话上下文（按时间顺序，可能为节选）】',
    mainUnavailable: '（暂时无法读取主会话上下文）',
    sectionAncestor: n => `【上级追问 ${String(n)}（引用原文如下）】`,
    sectionCurrent: '【当前追问线程】',
    quoteLabel: '引用原文：',
    historyLabel: '此前对话：',
    questionLabel: '【用户的新问题】',
    none: '（空）',
  }
}

function systemPrompt(locale) {
  if (locale === 'en') {
    return 'You help the user understand a conversation they are reading. The user selected a passage and asks a follow-up question. Answer using only the supplied main-conversation context, follow-up thread history, and quoted text. Do not invent facts that are absent from the context; if information is missing, say what is missing. Be direct, accurate, and concise, and reply in the same language as the user\'s question.'
  }
  return '你负责帮助用户理解其正在阅读的主对话。用户选中了一段内容并向你追问。请依据提供的主会话上下文、追问线程历史以及引用原文来回答。不要编造上下文中没有的事实；如果信息不足，请说明缺少什么。回答要直接、准确、简洁，并使用与用户问题相同的语言。'
}

function formatMessages(messages, labels) {
  return messages
    .map(m => `${m.role === 'user' ? labels.roleUser : labels.roleAssistant}${m.text}`)
    .join('\n\n')
}

/**
 * Assemble the single user prompt. Essential material (question, quote) always
 * fits; the remaining token budget is shared: current thread history, nearest
 * ancestor threads, then the newest main-conversation segments.
 */
function buildPrompt(data, system, contextWindow) {
  const labels = labelsOf(data.locale)
  const budgetTokens = Math.max(2048, Math.min(typeof contextWindow === 'number' ? contextWindow : 32000, 160000))
  const question = clipText(data.question, 4000)
  const quote = clipText(data.quote || '', 6000)
  let remaining = budgetTokens - MAX_OUTPUT_TOKENS - estimateTokens(system) - estimateTokens(question) - estimateTokens(quote) - 600
  if (remaining < 600) remaining = 600
  const threadBudget = Math.floor(remaining * 0.55)
  let usedThread = 0

  const history = data.history.slice(-60)
  const pickedHistory = []
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const item = history[i]
    const text = clipText(String(item.text || ''), 3000)
    if (text.trim() === '') continue
    const cost = estimateTokens(text) + 12
    if (usedThread + cost > threadBudget) break
    usedThread += cost
    pickedHistory.unshift({ role: item.role, text })
  }

  const pickedAncestors = []
  const ancestors = data.ancestorThreads.slice(-6)
  for (let i = ancestors.length - 1; i >= 0; i -= 1) {
    const ancestor = ancestors[i]
    const ancestorQuote = clipText(String(ancestor.quote || ''), 2000)
    const ancestorMessages = Array.isArray(ancestor.messages) ? ancestor.messages.slice(-20) : []
    const block = []
    let blockCost = estimateTokens(ancestorQuote) + 60
    for (let j = ancestorMessages.length - 1; j >= 0; j -= 1) {
      const item = ancestorMessages[j]
      const text = clipText(String(item.text || ''), 2000)
      if (text.trim() === '') continue
      const cost = estimateTokens(text) + 12
      if (usedThread + blockCost + cost > threadBudget) break
      blockCost += cost
      block.unshift({ role: item.role, text })
    }
    if (usedThread + blockCost > threadBudget) break
    usedThread += blockCost
    pickedAncestors.unshift({ quote: ancestorQuote, messages: block })
  }

  const mainBudget = remaining - usedThread
  const segments = data.mainSegments.slice(-200)
  const pickedMain = []
  let usedMain = 0
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const segment = segments[i]
    const text = clipText(segment.text, 2000)
    if (text.trim() === '') continue
    const cost = estimateTokens(text) + 10
    if (usedMain + cost > mainBudget) break
    usedMain += cost
    pickedMain.unshift({ role: segment.role, text })
  }

  const parts = []
  if (pickedMain.length > 0) {
    parts.push(`${labels.sectionMain}\n${formatMessages(pickedMain, labels)}`)
  } else {
    parts.push(`${labels.sectionMain}\n${labels.mainUnavailable}`)
  }
  pickedAncestors.forEach((ancestor, index) => {
    const lines = [labels.sectionAncestor(index + 1), labels.quoteLabel, '"""', ancestor.quote, '"""']
    if (ancestor.messages.length > 0) {
      lines.push(labels.historyLabel, formatMessages(ancestor.messages, labels))
    }
    parts.push(lines.join('\n'))
  })
  const current = [labels.sectionCurrent, labels.quoteLabel, '"""', quote || labels.none, '"""']
  if (pickedHistory.length > 0) {
    current.push(labels.historyLabel, formatMessages(pickedHistory, labels))
  }
  parts.push(current.join('\n'))
  parts.push(`${labels.questionLabel}\n${question}`)
  return parts.join('\n\n')
}

function normalizeMessages(value, maxItems, maxChars) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const item of value.slice(-maxItems)) {
    if (item === null || typeof item !== 'object') continue
    const role = item.role === 'user' || item.role === 'assistant' ? item.role : null
    if (role === null || typeof item.text !== 'string') continue
    const text = clipText(item.text, maxChars)
    if (text.trim() === '') continue
    out.push({ role, text })
  }
  return out
}

function normalizeAncestors(value) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const item of value.slice(-8)) {
    if (item === null || typeof item !== 'object') continue
    out.push({
      quote: typeof item.quote === 'string' ? clipText(item.quote, 4000) : '',
      messages: normalizeMessages(item.messages, 40, 3000),
    })
  }
  return out
}

function userMessage(text) {
  const id = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `fu-${String(Date.now())}-${Math.random().toString(36).slice(2)}`
  return {
    id,
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'plugin', plugin: 'dsh-followup' },
  }
}

function failureMessage(failure, locale) {
  const fallback = locale === 'en' ? 'The model request failed.' : '模型调用失败。'
  if (!failure) return fallback
  if (typeof failure === 'string') return failure
  if (typeof failure.message === 'string' && failure.message !== '') return failure.message
  if (typeof failure.kind === 'string') {
    return locale === 'en' ? `The model request failed (${failure.kind}).` : `模型调用失败（${failure.kind}）。`
  }
  try {
    return JSON.stringify(failure).slice(0, 500)
  } catch {
    return fallback
  }
}

// ────────────────────────────────────────────────────────────────────────────
// API methods
// ────────────────────────────────────────────────────────────────────────────

async function buildCatalog(ctx) {
  const providers = await ctx.llm.listProviders()
  const groups = []
  const failures = []
  const list = Array.isArray(providers) ? providers : []
  for (const provider of list) {
    if (!provider || typeof provider.id !== 'string') continue
    try {
      const models = await ctx.llm.listModels(provider.id)
      const enriched = []
      for (const model of Array.isArray(models) ? models : []) {
        if (!model || typeof model.id !== 'string') continue
        let reasoning = null
        let contextWindow = null
        try {
          const info = await ctx.llm.resolveModelInfo(provider.id, model.id)
          const src = info?.reasoning
          if (src && Array.isArray(src.efforts)) {
            const efforts = src.efforts
              .filter(e => e && typeof e.id === 'string')
              .map(e => ({
                id: e.id,
                name: typeof e.name === 'string' && e.name !== '' ? e.name : e.id,
                ...(typeof e.description === 'string' && e.description !== '' ? { description: e.description } : {}),
              }))
            reasoning = {
              efforts,
              ...(typeof src.defaultEffort === 'string' && src.defaultEffort !== '' ? { defaultEffort: src.defaultEffort } : {}),
            }
          }
          if (typeof info?.context?.contextWindow === 'number') contextWindow = info.context.contextWindow
        } catch { /* capability details are best-effort */ }
        enriched.push({
          id: model.id,
          name: typeof model.name === 'string' && model.name !== '' ? model.name : model.id,
          provider: provider.id,
          ...(typeof model.description === 'string' && model.description !== '' ? { description: model.description } : {}),
          reasoning,
          contextWindow,
        })
      }
      groups.push({
        id: provider.id,
        name: typeof provider.name === 'string' && provider.name !== '' ? provider.name : provider.id,
        models: enriched,
      })
    } catch (error) {
      failures.push({
        id: provider.id,
        name: typeof provider.name === 'string' && provider.name !== '' ? provider.name : provider.id,
        message: messageOf(error),
      })
    }
  }
  let defaultSelection = null
  try {
    const agentDefaultModel = ctx.get('agentDefaultModel')
    if (agentDefaultModel && typeof agentDefaultModel.currentSelection === 'function') {
      const selection = agentDefaultModel.currentSelection()
      if (selection && typeof selection.provider === 'string' && typeof selection.model === 'string') {
        defaultSelection = {
          provider: selection.provider,
          model: selection.model,
          ...(typeof selection.reasoningEffort === 'string' && selection.reasoningEffort !== ''
            ? { reasoningEffort: selection.reasoningEffort }
            : {}),
        }
      }
    }
  } catch { /* no default-model service on this host */ }
  return { groups, default: defaultSelection, failures }
}

async function handleAsk(ctx, payload, req, res) {
  const record = payload !== null && typeof payload === 'object' ? payload : {}
  const sessionId = requireString(payload, 'sessionId')
  const question = requireString(payload, 'question')
  const quote = typeof record.quote === 'string' ? clipText(record.quote, 12000) : ''
  const model = record.model
  if (model === null || typeof model !== 'object'
    || typeof model.provider !== 'string' || model.provider.trim() === ''
    || typeof model.model !== 'string' || model.model.trim() === '') {
    throw new ApiError('bad-request', 'missing or invalid "model"')
  }
  const reasoningEffort = typeof model.reasoningEffort === 'string' && model.reasoningEffort !== ''
    ? model.reasoningEffort
    : undefined
  const locale = record.locale === 'en' ? 'en' : 'zh'
  const history = normalizeMessages(record.history, 80, 4000)
  const ancestorThreads = normalizeAncestors(record.ancestorThreads)

  let mainSegments = []
  try {
    const surface = await ctx.sessionQuery.readSurface(sessionId)
    mainSegments = extractSegments(surface?.events)
  } catch (error) {
    console.warn('[dsh-followup] readSurface failed; answering without the main context:', error)
  }

  let contextWindow = null
  try {
    const info = await ctx.llm.resolveModelInfo(model.provider, model.model)
    if (typeof info?.context?.contextWindow === 'number') contextWindow = info.context.contextWindow
  } catch { /* unknown window → conservative default */ }

  const system = systemPrompt(locale)
  const prompt = buildPrompt({
    locale,
    question,
    quote,
    history,
    ancestorThreads,
    mainSegments,
  }, system, contextWindow)

  const controller = new AbortController()
  const onClose = () => {
    if (!res.writableEnded) controller.abort()
  }
  res.on('close', onClose)
  req.on('aborted', onClose)

  res.writeHead(200, {
    'content-type': 'application/x-ndjson; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    'x-accel-buffering': 'no',
  })

  const send = (event) => {
    if (res.writableEnded || res.destroyed) return
    try {
      res.write(`${JSON.stringify(event)}\n`)
    } catch { /* peer already gone */ }
  }

  let terminal = false
  try {
    const chunks = ctx.llm.stream({
      provider: model.provider,
      model: model.model,
      messages: [userMessage(prompt)],
      system,
      maxTokens: MAX_OUTPUT_TOKENS,
      ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
      signal: controller.signal,
    })
    for await (const chunk of chunks) {
      if (controller.signal.aborted) break
      if (!chunk || typeof chunk !== 'object') continue
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string' && chunk.text !== '') {
        send({ type: 'delta', text: chunk.text })
      } else if (chunk.type === 'finish') {
        terminal = true
        const kind = chunk.reason?.kind
        if (kind === 'error') {
          send({ type: 'error', message: failureMessage(chunk.reason?.failure, locale) })
        } else if (kind === 'aborted') {
          send({ type: 'aborted' })
        } else {
          send({ type: 'done', reason: typeof kind === 'string' ? kind : 'stop' })
        }
      }
    }
    if (!terminal && !controller.signal.aborted) send({ type: 'done', reason: 'stop' })
  } catch (error) {
    if (!controller.signal.aborted) {
      send({ type: 'error', message: messageOf(error) })
    }
  } finally {
    res.off('close', onClose)
    req.off('aborted', onClose)
    if (!res.writableEnded) {
      try { res.end() } catch { /* already closed */ }
    }
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Plugin entry
// ────────────────────────────────────────────────────────────────────────────

export function apply(ctx) {
  console.info('[dsh-followup] host applied')

  const fence = (req) => {
    try {
      return isTrustedApiRequest(req, trustedHostsOf(ctx), bindHostOf(ctx), bindProtocolOf(ctx))
    } catch (error) {
      console.warn('[dsh-followup] the trust fence failed; refusing the request:', error)
      return false
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: API_PREFIX,
    handler: async (req, res) => {
      if (!fence(req)) {
        writeJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'forbidden' } })
        return
      }
      if (req.method !== 'POST') {
        writeJson(res, 405, { ok: false, error: { code: 'method-error', message: 'method not allowed' } })
        return
      }
      const pathname = new URL(req.url ?? '/', 'http://dsh.internal').pathname
      let method
      if (pathname === `${API_PREFIX}/catalog`) method = 'catalog'
      else if (pathname === `${API_PREFIX}/ask`) method = 'ask'
      if (method === undefined) {
        writeJson(res, 404, { ok: false, error: { code: 'not-found', message: 'unknown followup API method' } })
        return
      }
      try {
        const payload = await readJsonBody(req)
        if (method === 'catalog') {
          writeOk(res, await buildCatalog(ctx))
        } else {
          await handleAsk(ctx, payload, req, res)
        }
      } catch (error) {
        writeError(res, error)
      }
    },
  }), 'dsh-followup: /followup/api routes')
}
