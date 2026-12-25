/**
 * dsh-followup client half.
 *
 *  - Selecting text in the main chat (left-drag / keyboard) shows a 「追问」
 *    button right beside the native 「引用文本」 button (shell.overlay).
 *  - A right-sidebar page tab (kind `followup`) hosting one panel with:
 *    thread history (tree), model + reasoning-effort pickers, streaming answers,
 *    and nested follow-up (left-select text inside a panel message).
 *
 * Threads are stored per session in localStorage through a module-level store
 * shared by every view (panel, floating windows, selection tools); the host
 * API is stateless: the main session context is always read live from the
 * main session surface.
 */
window.__ModuleLoader__.load({
  id: 'dsh-followup',
  factory: (require) => {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const createPortal = ReactDOM && typeof ReactDOM.createPortal === 'function' ? ReactDOM.createPortal : null
    const { useState, useEffect, useLayoutEffect, useRef, useMemo, Component } = React
    let MarkdownText = null
    try {
      const primitives = require('@deepseek-ai/dsh-client-ui-primitives')
      MarkdownText = primitives && primitives.MarkdownText ? primitives.MarkdownText : null
    } catch (error) {
      console.warn('[dsh-followup] Markdown renderer is unavailable; answers will stay plain text:', error)
    }

    const SELECTION_OVERLAY_ID = 'dsh-followup:chat-selection'
    const TAB_ID = 'dsh-followup:panel'
    const TAB_KIND = 'followup'
    const STORAGE_PREFIX = 'dsh-followup.v1.'
    const FLOAT_STORAGE_KEY = 'dsh-followup.floats.v1'
    const FLOAT_OVERLAY_ID = 'dsh-followup:floats'
    const MAX_QUOTE_CHARS = 12000
    const MAX_THREADS = 80
    const FLOAT_DEFAULT_W = 420
    const FLOAT_DEFAULT_H = 520
    const FLOAT_MIN_W = 300
    const FLOAT_MIN_H = 220
    // Portaled to document.body so floats sit above the whole DSH frame (sidebar, drawer,
    // native float layer). Keep this below the selection-toolbar z-index (2147483000).
    const FLOAT_Z_BASE = 1000000000
    const ZOOM_STORAGE_KEY = 'dsh-followup.zoom.v1'
    const ZOOM_MIN = 60
    const ZOOM_MAX = 150
    const ZOOM_DEFAULT = 100
    const ZOOM_STEP = 10
    const ZOOM_WHEEL_THRESHOLD = 40

    // ── Copy ────────────────────────────────────────────────────────────────
    const IS_ZH = typeof navigator !== 'undefined' && /^zh/i.test(navigator.language || '')
    const LANG_CODE = IS_ZH ? 'zh' : 'en'
    const TXT = IS_ZH
      ? {
          tabTitle: '追问',
          tabDesc: '选中文本，在当前会话上下文里追问',
          ask: '追问',
          askSidebar: '侧边栏追问',
          askFloat: '浮窗追问',
          close: '关闭',
          copy: '复制',
          copied: '已复制',
          copyFailed: '复制失败',
          history: '历史',
          directAsk: '直接提问',
          direct: '直接提问',
          directHint: '在下方输入你的问题；点击“图片”可添加图片。',
          newHint: '在对话中选中文本，松开鼠标后可选「侧边栏追问」或「浮窗追问」；面板或浮窗里选中文字也可以继续追问。',
          emptyThreads: '还没有追问。',
          addImage: '图片',
          imageAlt: '图片',
          imageOnlyQuestion: '请描述并解释这张图片。',
          explainSelectionQuestion: '请解释这段文字。',
          imageTooMany: '图片数量超过限制。',
          imageTypeUnsupported: '不支持这种图片格式（支持 PNG / JPEG / WebP / GIF）。',
          imageTooLarge: '图片太大，超过当前 DSH 的大小限制。',
          imageTotalTooLarge: '图片总大小超过限制。',
          imageReadFailed: '读取图片失败。',
          imageUnavailable: '当前 DSH 不支持图片附件。',
          imageModelUnsupported: '当前模型不支持图片输入，请选择支持图片的模型。',
          imageLoadFailed: '图片加载失败',
          imageLoading: '图片加载中…',
          removeImage: '移除图片',
          quote: '引用',
          expandQuote: '展开',
          collapseQuote: '收起',
          quoteExpandTitle: '展开引用内容',
          quoteCollapseTitle: '收起引用内容',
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
          mdFootnotes: '脚注',
          dragGhostBody: '拖到空白区域松开，创建浮窗',
          dragGhostBadge: '浮窗',
          dragHint: '拖动到空白处可创建浮窗',
          inputPlaceholder: '继续追问…（Enter 发送，Shift+Enter 换行）',
          quotedPlaceholder: '输入追问；留空按 Enter 解释选中文字（Shift+Enter 换行）',
          streaming: '生成中…',
          stopped: '已停止',
          error: '出错了',
          emptyAnswer: '（没有文本输出）',
          legacyEmpty: '这次没有返回正文。可能是推理耗尽了当时的输出额度，请点「重试」。',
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
          askSidebar: 'Ask in sidebar',
          askFloat: 'Ask in window',
          close: 'Close',
          copy: 'Copy',
          copied: 'Copied',
          copyFailed: 'Copy failed',
          history: 'History',
          directAsk: 'Ask directly',
          direct: 'Direct question',
          directHint: 'Type your question below; click "Image" to attach pictures.',
          newHint: 'Select text in the conversation and release the mouse, then choose "Ask in sidebar" or "Ask in window". Selecting text inside a follow-up answer also lets you ask again.',
          emptyThreads: 'No follow-ups yet.',
          addImage: 'Image',
          imageAlt: 'Image',
          imageOnlyQuestion: 'Please describe and explain this image.',
          explainSelectionQuestion: 'Please explain this text.',
          imageTooMany: 'Too many images for one message.',
          imageTypeUnsupported: 'This image type is not supported (PNG / JPEG / WebP / GIF).',
          imageTooLarge: 'This image is larger than the current DSH limit.',
          imageTotalTooLarge: 'The total image size exceeds the limit.',
          imageReadFailed: 'Could not read the image.',
          imageUnavailable: 'Image attachments are unavailable on this DSH host.',
          imageModelUnsupported: 'The selected model does not accept images. Choose a vision-capable model.',
          imageLoadFailed: 'Failed to load image',
          imageLoading: 'Loading image…',
          removeImage: 'Remove image',
          quote: 'Quote',
          expandQuote: 'Show',
          collapseQuote: 'Hide',
          quoteExpandTitle: 'Show quoted text',
          quoteCollapseTitle: 'Hide quoted text',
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
          mdFootnotes: 'Footnotes',
          dragGhostBody: 'Drop on an empty area to create a floating window',
          dragGhostBadge: 'Float',
          dragHint: 'Drag to an empty area to create a floating window',
          inputPlaceholder: 'Ask a follow-up… (Enter to send, Shift+Enter for a newline)',
          quotedPlaceholder: 'Ask a follow-up, or press Enter to explain the selected text (Shift+Enter for a newline)',
          streaming: 'Generating…',
          stopped: 'Stopped',
          error: 'Error',
          emptyAnswer: '(no text output)',
          legacyEmpty: 'No answer was returned. The reasoning may have used the entire output allowance at the time; click Retry.',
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

    // Identity-stable Markdown chrome labels: MarkdownText caches streaming renders on this object.
    const MD_LABELS = {
      code: { copyLabel: TXT.copy, copiedLabel: TXT.copied },
      footnotes: TXT.mdFootnotes,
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
      zoomSurface: {
        display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden',
        boxSizing: 'border-box', flexShrink: 0, transformOrigin: 'top left',
      },
      header: {
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
        padding: '8px 10px', borderBottom: '1px solid ' + C.border1, flexShrink: 0,
      },
      title: { fontWeight: 600, fontSize: 13 },
      headerActions: { display: 'flex', alignItems: 'center', gap: 6 },
      history: {
        flexShrink: 0, maxHeight: '38%', overflowY: 'auto', borderBottom: '1px solid ' + C.border1,
        padding: '6px 8px', background: C.layer1,
      },
      historyRow: { display: 'flex', alignItems: 'center', gap: 4, padding: '1px 0' },
      threadWrap: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 },
      threadHead: { flexShrink: 0, padding: '8px 10px 0' },
      quote: { borderLeft: '3px solid ' + C.primary, background: C.layer1, padding: '4px 8px', borderRadius: 4, marginBottom: 6 },
      quoteHead: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
      quoteLabel: { fontSize: 11, color: C.text2, flexShrink: 0 },
      quoteSummary: {
        flex: '1 1 60px', minWidth: 0, fontSize: 11, color: C.text2,
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      },
      quoteToggle: { flexShrink: 0, marginLeft: 'auto', padding: '1px 6px', fontSize: 11, lineHeight: 1.35, borderRadius: 4 },
      quoteText: { fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 96, overflowY: 'auto', color: C.text, marginTop: 4 },
      modelRow: { display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px', flexShrink: 0, flexWrap: 'wrap' },
      select: {
        font: 'inherit', fontSize: 12, padding: '3px 6px', borderRadius: 6, border: '1px solid ' + C.border2,
        background: C.layer2, color: C.text, outline: 'none', minWidth: 0, maxWidth: '100%',
      },
      smallLabel: { fontSize: 11, color: C.text2, flexShrink: 0 },
      messages: { flex: 1, minHeight: 0, overflowY: 'auto', padding: '8px 10px' },
      msg: { marginBottom: 10, width: '100%', minWidth: 0, display: 'flex', flexDirection: 'column' },
      msgUserRow: { alignItems: 'flex-end' },
      msgAssistantRow: { alignItems: 'flex-start' },
      msgRole: { fontSize: 11, color: C.text2, marginBottom: 2 },
      msgUser: {
        background: C.layer2, border: '1px solid ' + C.border2, borderRadius: 12, padding: '8px 11px',
        maxWidth: '88%', boxSizing: 'border-box', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: C.text,
      },
      msgUserText: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: C.text, fontSize: 14, fontWeight: 500 },
      msgAssistant: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: C.text },
      msgAssistantMd: { wordBreak: 'break-word', color: C.text, minWidth: 0 },
      msgImages: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 },
      msgImage: { maxWidth: 'min(220px, 100%)', maxHeight: 220, borderRadius: 6, border: '1px solid ' + C.border2, display: 'block', cursor: 'default' },
      imageBox: {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 72, minHeight: 40,
        padding: '4px 8px', borderRadius: 6, border: '1px solid ' + C.border2, background: C.layer2,
        color: C.text2, fontSize: 11, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      },
      imageStrip: { display: 'flex', gap: 6, padding: '8px 10px 0', flexWrap: 'wrap', alignItems: 'center', flexShrink: 0 },
      thumb: {
        position: 'relative', width: 64, height: 64, borderRadius: 6, overflow: 'hidden',
        border: '1px solid ' + C.border2, background: C.layer2, flexShrink: 0,
      },
      thumbImg: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
      thumbRemove: {
        position: 'absolute', top: 2, right: 2, width: 18, height: 18, borderRadius: 9, border: 'none', padding: 0,
        cursor: 'pointer', background: C.overlay, color: C.text, fontSize: 12, lineHeight: '16px',
      },
      attachBtn: { flexShrink: 0, height: 32 },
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

    function focusThreadComposer(threadId) {
      if (!threadId) return
      const safeId = String(threadId).replace(/["\\]/g, '\\$&')
      let tries = 0
      let timer = 0
      const attempt = () => {
        try {
          const root = document.querySelector('[data-dsh-followup-thread="' + safeId + '"]')
          const area = root && root.querySelector('textarea')
          if (area) {
            area.focus()
            return true
          }
        } catch { /* ignore */ }
        return false
      }
      const tick = () => {
        if (attempt() || tries >= 20) return
        tries += 1
        timer = window.setTimeout(tick, 50)
      }
      const frame = requestAnimationFrame(tick)
      return () => {
        cancelAnimationFrame(frame)
        if (timer) window.clearTimeout(timer)
      }
    }

    function lowEffortId(modelInfo) {
      const efforts = modelInfo && modelInfo.reasoning && Array.isArray(modelInfo.reasoning.efforts)
        ? modelInfo.reasoning.efforts
        : []
      const byId = efforts.find(e => e && typeof e.id === 'string' && e.id.toLowerCase() === 'low')
      if (byId) return byId.id
      const byName = efforts.find(e => e && typeof e.id === 'string' && typeof e.name === 'string' && /^(low|低)$/i.test(e.name.trim()))
      return byName ? byName.id : ''
    }

    function pickEffortFor(modelInfo, requested) {
      const reasoning = modelInfo && modelInfo.reasoning
      if (!reasoning || !Array.isArray(reasoning.efforts) || reasoning.efforts.length === 0) return ''
      if (typeof requested === 'string' && requested && reasoning.efforts.some(e => e && e.id === requested)) return requested
      const low = lowEffortId(modelInfo)
      if (low) return low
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

    function normalizeStoredImageRef(value) {
      if (!value || typeof value !== 'object') return null
      if (typeof value.attachmentId !== 'string' || value.attachmentId.trim() === '') return null
      if (typeof value.mediaType !== 'string' || !/^image\/(png|jpeg|webp|gif)$/.test(value.mediaType)) return null
      const bytes = Number(value.bytes)
      const width = Number(value.width)
      const height = Number(value.height)
      if (!Number.isFinite(bytes) || bytes < 0 || !Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return null
      const out = {
        attachmentId: value.attachmentId,
        mediaType: value.mediaType,
        bytes: Math.trunc(bytes),
        width: Math.trunc(width),
        height: Math.trunc(height),
      }
      if (typeof value.name === 'string' && value.name.trim() !== '') out.name = clipText(value.name, 200)
      if (value.originalDimensions && typeof value.originalDimensions === 'object') {
        const ow = Number(value.originalDimensions.width)
        const oh = Number(value.originalDimensions.height)
        if (Number.isFinite(ow) && ow > 0 && Number.isFinite(oh) && oh > 0) {
          out.originalDimensions = { width: Math.trunc(ow), height: Math.trunc(oh) }
        }
      }
      return out
    }

    function normalizeStoredImages(value) {
      if (!Array.isArray(value)) return []
      return value.map(normalizeStoredImageRef).filter(Boolean).slice(-8)
    }

    function modelSupportsImages(modelInfo) {
      return !!(modelInfo && Array.isArray(modelInfo.inputModalities) && modelInfo.inputModalities.includes('image'))
    }

    function readImageFile(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(new Error('image read failed'))
        reader.onload = () => {
          const result = typeof reader.result === 'string' ? reader.result : ''
          const comma = result.indexOf(',')
          if (comma < 0) { reject(new Error('image data is not a data URL')); return }
          resolve({
            id: uid(),
            name: file.name || TXT.imageAlt,
            mediaType: file.type,
            data: result.slice(comma + 1),
            bytes: file.size,
            previewUrl: URL.createObjectURL(file),
          })
        }
        reader.readAsDataURL(file)
      })
    }

    function normalizeStoredMessage(value, index) {
      if (!value || typeof value !== 'object') return null
      const role = value.role === 'assistant' ? 'assistant' : value.role === 'user' ? 'user' : null
      if (role === null) return null
      const text = typeof value.text === 'string' ? value.text : ''
      const base = { role, text, createdAt: typeof value.createdAt === 'number' ? value.createdAt : index }
      if (role === 'user') {
        const images = normalizeStoredImages(value.images)
        return images.length > 0 ? { ...base, images } : base
      }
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
        if (message.role === 'user') {
          const images = normalizeStoredImages(message.images)
          out.push({ role: 'user', text: message.text, ...(images.length > 0 ? { images } : {}) })
        } else if (message.role === 'assistant' && (message.status === 'done' || message.status === 'stopped')) {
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
      const source = first ? first.text : (thread.quote || TXT.direct)
      const oneLine = source.replace(/\s+/g, ' ').trim()
      return clipText(oneLine, 48) || TXT.direct
    }

    // ── Model catalog (one shared store per page) ───────────────────────────
    const catalogStore = {
      state: { status: 'loading', groups: [], default: null, error: null, failures: [], imageLimits: null },
      promise: null,
      listeners: new Set(),
    }

    function setCatalogState(state) {
      catalogStore.state = state
      for (const listener of Array.from(catalogStore.listeners)) {
        try { listener() } catch (error) { console.warn('[dsh-followup] catalog listener failed:', error) }
      }
    }

    function subscribeCatalog(listener) {
      catalogStore.listeners.add(listener)
      return () => { catalogStore.listeners.delete(listener) }
    }

    let mainModelReader = null
    function setMainModelReader(reader) {
      mainModelReader = reader
    }

    function getMainModel(sessionId) {
      try { return mainModelReader ? mainModelReader(sessionId) : null } catch { return null }
    }

    function defaultModelSelection(sessionId) {
      const flat = flattenCatalog(catalogStore.state.groups)
      const cat = catalogStore.state
      const main = getMainModel(sessionId)
      const candidates = []
      if (main) candidates.push(main)
      if (cat && cat.default) candidates.push(cat.default)
      for (const candidate of candidates) {
        if (!candidate || typeof candidate.provider !== 'string' || typeof candidate.model !== 'string') continue
        const item = flat.find(x => x.provider === candidate.provider && x.model.id === candidate.model)
        if (!item) continue
        const effort = pickEffortFor(item.model, undefined)
        return { provider: candidate.provider, model: candidate.model, ...(effort ? { reasoningEffort: effort } : {}) }
      }
      if (main && typeof main.provider === 'string' && main.provider && typeof main.model === 'string' && main.model) {
        return { provider: main.provider, model: main.model }
      }
      if (flat.length > 0) {
        const item = flat[0]
        const effort = pickEffortFor(item.model, undefined)
        return { provider: item.provider, model: item.model.id, ...(effort ? { reasoningEffort: effort } : {}) }
      }
      if (cat && cat.default && cat.default.provider && cat.default.model) return { ...cat.default }
      return { provider: '', model: '' }
    }

    function resolveModelForSend(thread, sessionId) {
      const model = thread && thread.model
      if (model && typeof model.provider === 'string' && model.provider && typeof model.model === 'string' && model.model) {
        return { provider: model.provider, model: model.model, ...(model.reasoningEffort ? { reasoningEffort: model.reasoningEffort } : {}) }
      }
      return defaultModelSelection(sessionId)
    }

    // ── Session thread store (shared by panel, floats and selection tools) ──
    const sessions = new Map()
    const flights = new Map()

    function ensureSession(sessionId) {
      const key = String(sessionId || '')
      let entry = sessions.get(key)
      if (!entry) {
        entry = { threads: loadThreads(key), listeners: new Set() }
        sessions.set(key, entry)
      }
      return entry
    }

    function getThreads(sessionId) {
      return ensureSession(sessionId).threads
    }

    function subscribeThreads(sessionId, listener) {
      const entry = ensureSession(sessionId)
      entry.listeners.add(listener)
      return () => { entry.listeners.delete(listener) }
    }

    function emitThreads(sessionId) {
      const entry = sessions.get(String(sessionId || ''))
      if (!entry) return
      for (const listener of Array.from(entry.listeners)) {
        try { listener() } catch (error) { console.warn('[dsh-followup] thread listener failed:', error) }
      }
    }

    function mutateThreads(sessionId, updater) {
      const key = String(sessionId || '')
      const entry = ensureSession(key)
      const prev = entry.threads
      let next
      try { next = updater(prev) } catch (error) {
        console.warn('[dsh-followup] thread update failed:', error)
        return false
      }
      if (!Array.isArray(next) || next === prev) return false
      entry.threads = next
      saveThreads(key, next)
      const nextIds = new Set(next.map(t => t.id))
      for (const thread of prev) {
        if (!nextIds.has(thread.id)) abortThreadFlight(thread.id)
      }
      emitThreads(key)
      pruneFloatsForSession(key, nextIds)
      return true
    }

    function useThreads(sessionId) {
      const [threads, setThreads] = useState(() => getThreads(sessionId))
      useEffect(() => {
        setThreads(getThreads(sessionId))
        return subscribeThreads(sessionId, () => setThreads(getThreads(sessionId)))
      }, [sessionId])
      return threads
    }

    function findThread(sessionId, threadId) {
      return getThreads(sessionId).find(t => t.id === threadId) || null
    }

    function isThreadStreaming(threadId) {
      return flights.has(threadId)
    }

    function abortThreadFlight(threadId) {
      const flight = flights.get(threadId)
      if (!flight) return
      try { flight.controller.abort() } catch { /* ignore */ }
    }

    function stopThread(threadId) {
      abortThreadFlight(threadId)
    }

    function makeThread(sessionId, quote, parentThreadId, requestId, baseModel) {
      const now = Date.now()
      let model = { provider: '', model: '' }
      if (baseModel && typeof baseModel.provider === 'string' && baseModel.provider && typeof baseModel.model === 'string' && baseModel.model) {
        const inherited = normalizeStoredModel(baseModel)
        const item = flattenCatalog(catalogStore.state.groups).find(x => x.provider === inherited.provider && x.model.id === inherited.model)
        if (item) {
          const effort = pickEffortFor(item.model, undefined)
          model = { provider: inherited.provider, model: inherited.model, ...(effort ? { reasoningEffort: effort } : {}) }
        } else {
          model = inherited
        }
      } else {
        model = normalizeStoredModel(defaultModelSelection(sessionId))
      }
      return {
        id: uid(),
        sessionId,
        parentThreadId: parentThreadId || null,
        requestId: requestId || null,
        quote: clipText(quote || '', MAX_QUOTE_CHARS),
        model,
        messages: [],
        createdAt: now,
        updatedAt: now,
      }
    }

    function createThread(sessionId, options) {
      const opts = options || {}
      const quote = clipText(typeof opts.quote === 'string' ? opts.quote : '', MAX_QUOTE_CHARS)
      if (opts.requestId) {
        const existing = getThreads(sessionId).find(t => t.requestId === opts.requestId)
        if (existing) return existing
      }
      if (!quote.trim() && opts.direct !== true) return null
      const parent = opts.parentThreadId ? findThread(sessionId, opts.parentThreadId) : null
      let base = opts.model
      if (!base && parent && parent.model && parent.model.provider && parent.model.model) base = { ...parent.model }
      const thread = makeThread(sessionId, quote, parent ? parent.id : null, opts.requestId || null, base)
      mutateThreads(sessionId, prev => limitThreads([...prev, thread]))
      return thread
    }

    function ancestorChainOf(sessionId, thread) {
      const byId = new Map(getThreads(sessionId).map(t => [t.id, t]))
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

    function fillMissingModels() {
      if (catalogStore.state.status !== 'ready') return
      for (const [sessionId] of Array.from(sessions.entries())) {
        const current = ensureSession(sessionId).threads
        let changed = false
        const fallback = defaultModelSelection(sessionId)
        const next = current.map((thread) => {
          if (thread.model && thread.model.provider && thread.model.model) return thread
          changed = true
          return { ...thread, model: { ...fallback } }
        })
        if (changed) mutateThreads(sessionId, () => next)
      }
    }

    function removeThread(sessionId, threadId) {
      const ids = new Set([threadId])
      let changed = true
      while (changed) {
        changed = false
        for (const thread of getThreads(sessionId)) {
          if (thread.parentThreadId && ids.has(thread.parentThreadId) && !ids.has(thread.id)) {
            ids.add(thread.id)
            changed = true
          }
        }
      }
      for (const id of ids) abortThreadFlight(id)
      mutateThreads(sessionId, prev => prev.filter(t => !ids.has(t.id)))
      return ids
    }

    // Pressing Enter in a quoted follow-up with an empty composer asks for an
    // explanation of the quoted text. A pending image keeps the existing
    // image-only default; a direct question with no quote still needs text.
    function pickSubmitQuestion(thread, composerText, pendingImages) {
      const text = String(composerText == null ? '' : composerText).trim()
      if (text) return text
      if (Array.isArray(pendingImages) && pendingImages.length > 0) return ''
      if (thread && typeof thread.quote === 'string' && thread.quote.trim()) return TXT.explainSelectionQuestion
      return ''
    }

    function sendQuestion(sessionId, threadId, rawQuestion, options) {
      const opts = options || {}
      const encodedImages = Array.isArray(opts.encodedImages) ? opts.encodedImages : []
      const imageRefs = normalizeStoredImages(opts.imageRefs)
      const rawText = String(rawQuestion == null ? '' : rawQuestion).trim()
      if (!rawText && encodedImages.length === 0 && imageRefs.length === 0) return 'empty'
      if (flights.has(threadId)) return 'busy'
      const thread = findThread(sessionId, threadId)
      if (!thread) return 'missing'
      const model = resolveModelForSend(thread, sessionId)
      if (!model.provider || !model.model) return 'no-model'
      const question = rawText || TXT.imageOnlyQuestion
      const ancestors = ancestorChainOf(sessionId, thread)
      const history = pickHistory(thread.messages)
      const controller = new AbortController()
      flights.set(threadId, { controller, sessionId })

      const userMsg = {
        role: 'user', text: question, createdAt: Date.now(),
        ...(imageRefs.length > 0 ? { images: imageRefs } : {}),
      }
      const assistantMsg = { role: 'assistant', text: '', status: 'streaming', modelUsed: { ...model }, createdAt: Date.now() }
      mutateThreads(sessionId, prev => prev.map(t => t.id === threadId
        ? { ...t, model, messages: [...t.messages, userMsg, assistantMsg], updatedAt: Date.now() }
        : t))

      const settle = (status, errorMessage) => {
        mutateThreads(sessionId, prev => prev.map((t) => {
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
        mutateThreads(sessionId, prev => prev.map((t) => {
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
        } else if (event.type === 'images' && Array.isArray(event.images)) {
          const refs = normalizeStoredImages(event.images)
          if (refs.length > 0) {
            mutateThreads(sessionId, prev => prev.map((t) => {
              if (t.id !== threadId) return t
              const messages = t.messages.slice()
              for (let i = messages.length - 1; i >= 0; i -= 1) {
                if (messages[i].role === 'user' && messages[i].createdAt === userMsg.createdAt) {
                  messages[i] = { ...messages[i], images: refs }
                  break
                }
              }
              return { ...t, messages, updatedAt: Date.now() }
            }))
          }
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

      ;(async () => {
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
              ...(encodedImages.length > 0 ? { images: encodedImages } : {}),
              ...(imageRefs.length > 0 ? { imageRefs } : {}),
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
          if (!terminal) {
            if (controller.signal.aborted || (error && error.name === 'AbortError')) settle('stopped')
            else settle('error', messageOf(error))
          }
        } finally {
          const current = flights.get(threadId)
          if (current && current.controller === controller) {
            flights.delete(threadId)
            emitThreads(sessionId)
          }
        }
      })()

      return 'sent'
    }

    function retryThread(sessionId, threadId) {
      const thread = findThread(sessionId, threadId)
      if (!thread || flights.has(threadId)) return false
      const messages = thread.messages.slice()
      const last = messages[messages.length - 1]
      if (!last || last.role !== 'assistant') return false
      const emptyDone = last.status === 'done' && String(last.text || '').trim() === ''
      if (last.status !== 'error' && last.status !== 'stopped' && !emptyDone) return false
      messages.pop()
      let userIndex = -1
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (messages[i].role === 'user') { userIndex = i; break }
      }
      if (userIndex < 0) return false
      const model = resolveModelForSend(thread, sessionId)
      if (!model.provider || !model.model) return false
      const question = messages[userIndex].text
      const imageRefs = normalizeStoredImages(messages[userIndex].images)
      messages.splice(userIndex, 1)
      mutateThreads(sessionId, prev => prev.map(t => t.id === threadId ? { ...t, messages } : t))
      return sendQuestion(sessionId, threadId, question, { imageRefs }) === 'sent'
    }

    function selectThreadModel(sessionId, threadId, key) {
      const item = flattenCatalog(catalogStore.state.groups).find(x => x.key === key)
      if (!item) return
      const effort = pickEffortFor(item.model, undefined)
      mutateThreads(sessionId, prev => prev.map(t => t.id === threadId
        ? { ...t, model: { provider: item.provider, model: item.model.id, ...(effort ? { reasoningEffort: effort } : {}) } }
        : t))
    }

    function selectThreadEffort(sessionId, threadId, value) {
      const thread = findThread(sessionId, threadId)
      if (!thread) return
      const nextModel = { provider: thread.model.provider, model: thread.model.model }
      if (value) nextModel.reasoningEffort = value
      mutateThreads(sessionId, prev => prev.map(t => t.id === threadId ? { ...t, model: nextModel } : t))
    }

    function installStorageSync() {
      if (installStorageSync.installed) return () => {}
      installStorageSync.installed = true
      const onStorage = (event) => {
        if (event.key === ZOOM_STORAGE_KEY) {
          zoomStore.values = loadZoomValues()
          zoomStore.wheelAccumulator = { sidebar: 0, float: 0 }
          emitZoom()
          return
        }
        if (event.key === FLOAT_STORAGE_KEY) {
          floatStore.windows = loadFloatWindows()
          floatStore.topZ = Math.max(1000, ...floatStore.windows.map(win => win.z || 0))
          emitFloats()
          return
        }
        if (typeof event.key !== 'string' || !event.key.startsWith(STORAGE_PREFIX)) return
        const sessionId = event.key.slice(STORAGE_PREFIX.length)
        const entry = sessions.get(sessionId)
        if (!entry) return
        entry.threads = loadThreads(sessionId)
        emitThreads(sessionId)
        pruneFloatsForSession(sessionId, new Set(entry.threads.map(t => t.id)))
      }
      window.addEventListener('storage', onStorage)
      return () => {
        window.removeEventListener('storage', onStorage)
        installStorageSync.installed = false
      }
    }

    // ── Floating window store (persisted per device; one window per thread) ──
    const floatStore = { windows: [], listeners: new Set(), topZ: 1000 }

    function sanitizeFloatWindow(value) {
      if (!value || typeof value !== 'object') return null
      if (typeof value.id !== 'string' || typeof value.sessionId !== 'string' || typeof value.threadId !== 'string') return null
      const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
      return {
        id: value.id,
        sessionId: value.sessionId,
        threadId: value.threadId,
        x: num(value.x, 90),
        y: num(value.y, 70),
        w: Math.max(FLOAT_MIN_W, num(value.w, FLOAT_DEFAULT_W)),
        h: Math.max(FLOAT_MIN_H, num(value.h, FLOAT_DEFAULT_H)),
        z: Math.max(0, num(value.z, 0)),
      }
    }

    function loadFloatWindows() {
      try {
        const raw = window.localStorage.getItem(FLOAT_STORAGE_KEY)
        if (!raw) return []
        const parsed = JSON.parse(raw)
        const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.windows) ? parsed.windows : [])
        const result = []
        for (const value of list) {
          const win = sanitizeFloatWindow(value)
          if (win) result.push({ ...win, ...fitFloatGeometry(win.x, win.y, win.w, win.h) })
        }
        return result
      } catch (error) {
        console.warn('[dsh-followup] floating windows could not be loaded:', error)
        return []
      }
    }

    floatStore.windows = loadFloatWindows()
    floatStore.topZ = Math.max(1000, ...floatStore.windows.map(win => win.z || 0))

    function persistFloatWindows() {
      try {
        window.localStorage.setItem(FLOAT_STORAGE_KEY, JSON.stringify({ version: 1, windows: floatStore.windows }))
      } catch (error) {
        console.warn('[dsh-followup] floating windows could not be saved:', error)
      }
    }

    function emitFloats() {
      for (const listener of Array.from(floatStore.listeners)) {
        try { listener() } catch (error) { console.warn('[dsh-followup] float listener failed:', error) }
      }
    }

    function subscribeFloats(listener) {
      floatStore.listeners.add(listener)
      return () => { floatStore.listeners.delete(listener) }
    }

    function mutateFloats(updater) {
      let next
      try { next = updater(floatStore.windows) } catch (error) {
        console.warn('[dsh-followup] floating window update failed:', error)
        return false
      }
      if (!Array.isArray(next) || next === floatStore.windows) return false
      floatStore.windows = next
      persistFloatWindows()
      emitFloats()
      return true
    }

    function useFloats() {
      const [windows, setWindows] = useState(() => floatStore.windows)
      useEffect(() => {
        const sync = () => setWindows(floatStore.windows)
        const off = subscribeFloats(sync)
        sync()
        return off
      }, [])
      return windows
    }

    // ── Ctrl+wheel interface zoom (persisted separately for the panel and floats) ──
    function sanitizeZoom(value) {
      const numeric = Number(value)
      if (!Number.isFinite(numeric)) return ZOOM_DEFAULT
      const stepped = Math.round(numeric / ZOOM_STEP) * ZOOM_STEP
      return clampNumber(stepped, ZOOM_MIN, ZOOM_MAX)
    }

    function loadZoomValues() {
      const fallback = { sidebar: ZOOM_DEFAULT, float: ZOOM_DEFAULT }
      try {
        const raw = window.localStorage.getItem(ZOOM_STORAGE_KEY)
        if (!raw) return fallback
        const parsed = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object') return fallback
        return {
          sidebar: sanitizeZoom(parsed.sidebar),
          float: sanitizeZoom(parsed.float),
        }
      } catch (error) {
        console.warn('[dsh-followup] interface zoom could not be loaded:', error)
        return fallback
      }
    }

    const zoomStore = {
      values: loadZoomValues(),
      listeners: new Set(),
      wheelAccumulator: { sidebar: 0, float: 0 },
    }

    function persistZoomValues() {
      try {
        window.localStorage.setItem(ZOOM_STORAGE_KEY, JSON.stringify({ version: 1, ...zoomStore.values }))
      } catch (error) {
        console.warn('[dsh-followup] interface zoom could not be saved:', error)
      }
    }

    function emitZoom() {
      for (const listener of Array.from(zoomStore.listeners)) {
        try { listener() } catch (error) { console.warn('[dsh-followup] zoom listener failed:', error) }
      }
    }

    function setZoomValue(scope, value) {
      if (scope !== 'sidebar' && scope !== 'float') return
      const next = sanitizeZoom(value)
      if (zoomStore.values[scope] === next) return
      zoomStore.values = { ...zoomStore.values, [scope]: next }
      zoomStore.wheelAccumulator[scope] = 0
      persistZoomValues()
      emitZoom()
    }

    function useZoomValue(scope) {
      const [value, setValue] = useState(() => zoomStore.values[scope] || ZOOM_DEFAULT)
      useEffect(() => {
        const sync = () => setValue(zoomStore.values[scope] || ZOOM_DEFAULT)
        zoomStore.listeners.add(sync)
        sync()
        return () => { zoomStore.listeners.delete(sync) }
      }, [scope])
      return value
    }

    function handleZoomWheel(event, scope) {
      if (!event || (!event.ctrlKey && !event.metaKey)) return false
      if (typeof event.preventDefault === 'function') event.preventDefault()
      if (scope !== 'sidebar' && scope !== 'float') return true
      let delta = Number(event.deltaY) || 0
      if (event.deltaMode === 1) delta *= 16
      else if (event.deltaMode === 2) delta *= (window.innerHeight || 800)
      if (delta === 0) return true
      const accumulated = (zoomStore.wheelAccumulator[scope] || 0) + delta
      if (accumulated >= ZOOM_WHEEL_THRESHOLD) {
        zoomStore.wheelAccumulator[scope] = 0
        setZoomValue(scope, zoomStore.values[scope] - ZOOM_STEP)
      } else if (accumulated <= -ZOOM_WHEEL_THRESHOLD) {
        zoomStore.wheelAccumulator[scope] = 0
        setZoomValue(scope, zoomStore.values[scope] + ZOOM_STEP)
      } else {
        zoomStore.wheelAccumulator[scope] = accumulated
      }
      return true
    }

    function useZoomWheel(ref, scope, enabled) {
      useEffect(() => {
        const node = ref.current
        if (!enabled || !node || typeof node.addEventListener !== 'function') return
        const onWheel = (event) => { handleZoomWheel(event, scope) }
        node.addEventListener('wheel', onWheel, { passive: false })
        return () => {
          try { node.removeEventListener('wheel', onWheel) } catch { /* ignore */ }
        }
      }, [scope, enabled])
    }

    function zoomSurfaceStyle(value) {
      const scale = sanitizeZoom(value) / 100
      return {
        ...S.zoomSurface,
        width: String(100 / scale) + '%',
        height: String(100 / scale) + '%',
        transform: 'scale(' + String(scale) + ')',
      }
    }

    function nextFloatZ() {
      floatStore.topZ += 1
      return floatStore.topZ
    }

    function focusFloat(winId, node) {
      const windows = floatStore.windows
      const target = windows.find(w => w.id === winId)
      if (!target) return null
      const top = windows.reduce((max, w) => Math.max(max, w.z || 0), 0)
      const topCount = windows.filter(w => (w.z || 0) === top).length
      const alreadyTop = (target.z || 0) === top && topCount === 1
      if (alreadyTop) {
        if (node && node.style) {
          try { node.style.zIndex = String(FLOAT_Z_BASE + (target.z || 0)) } catch { /* ignore */ }
        }
        return target.z || 0
      }
      const z = nextFloatZ()
      mutateFloats(prev => prev.map(w => (w.id === winId ? { ...w, z } : w)))
      if (node && node.style) {
        try { node.style.zIndex = String(FLOAT_Z_BASE + z) } catch { /* ignore */ }
      }
      return z
    }

    function clampNumber(value, min, max) {
      return Math.max(min, Math.min(value, Math.max(min, max)))
    }

    // The desktop caption leaves a 20px gap, matching the native dockkit floats.
    function windowsTitlebarInset() {
      try {
        const root = typeof document !== 'undefined' ? document.documentElement : null
        if (root && root.hasAttribute('data-windows-titlebar') && !root.hasAttribute('data-fullscreen')) {
          const caption = Number.parseFloat(root.style.getPropertyValue('--dsh-windows-titlebar-height'))
          return (Number.isFinite(caption) ? caption : 0) + 20
        }
      } catch { /* ignore */ }
      return 0
    }

    function fitFloatGeometry(x, y, w, h) {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
      const width = Math.min(Math.max(FLOAT_MIN_W, w), Math.max(FLOAT_MIN_W, vw))
      const height = Math.min(Math.max(FLOAT_MIN_H, h), Math.max(FLOAT_MIN_H, vh))
      return {
        x: clampNumber(x, 0, Math.max(0, vw - width)),
        y: clampNumber(y, 0, Math.max(0, vh - height)),
        w: width,
        h: height,
      }
    }

    // On Windows the native caption buttons (minimize / maximize / close) are an
    // Electron Window Controls Overlay drawn above web content. The float can sit
    // underneath that strip and be dragged from its left portion, but its own
    // header content must stay clear so its close button remains visible/clickable.
    function floatHeaderPadding(geometry) {
      const base = 8
      try {
        const overlay = typeof navigator !== 'undefined' ? navigator.windowControlsOverlay : null
        const vw = (typeof window !== 'undefined' && window.innerWidth) || 0
        if (!overlay || overlay.visible !== true || typeof overlay.getTitlebarAreaRect !== 'function') {
          return { left: base, right: base }
        }
        const rect = overlay.getTitlebarAreaRect()
        if (!rect || !(rect.height > 0) || !(rect.width > 0) || !vw) return { left: base, right: base }
        const top = rect.y ?? rect.top ?? 0
        const bottom = top + rect.height
        if (geometry.y >= bottom || geometry.y + 44 <= top) return { left: base, right: base }
        const areaLeft = rect.x ?? rect.left ?? 0
        const areaRight = areaLeft + rect.width
        const floatRight = geometry.x + geometry.w
        return {
          left: Math.max(base, areaLeft - geometry.x + base),
          right: Math.max(base, floatRight > areaRight ? floatRight - areaRight + base : base),
        }
      } catch {
        return { left: base, right: base }
      }
    }

    function openFloat(sessionId, threadId) {
      if (!findThread(sessionId, threadId)) return null
      const existing = floatStore.windows.find(w => w.sessionId === sessionId && w.threadId === threadId)
      if (existing) {
        focusFloat(existing.id)
        return existing
      }
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
      const w = Math.min(FLOAT_DEFAULT_W, Math.max(FLOAT_MIN_W, vw - 40))
      const h = Math.min(FLOAT_DEFAULT_H, Math.max(FLOAT_MIN_H, vh - 80))
      const step = (floatStore.windows.length % 6) * 24
      const x = clampNumber(90 + step, 0, Math.max(0, vw - w))
      const y = clampNumber(70 + step, 0, Math.max(0, vh - h))
      const win = { id: uid(), sessionId, threadId, x, y, w, h, z: nextFloatZ() }
      mutateFloats(prev => [...prev, win])
      return win
    }

    function closeFloat(winId) {
      mutateFloats(prev => {
        const next = prev.filter(w => w.id !== winId)
        return next.length === prev.length ? prev : next
      })
    }

    function setFloatThread(winId, threadId) {
      const target = floatStore.windows.find(w => w.id === winId)
      if (!target || !findThread(target.sessionId, threadId)) return
      const z = nextFloatZ()
      mutateFloats(prev => prev.map(w => (w.id === winId ? { ...w, threadId, z } : w)))
    }

    function updateFloatGeometry(winId, patch) {
      mutateFloats(prev => prev.map(w => (w.id === winId ? { ...w, ...patch } : w)))
    }

    function pruneFloatsForSession(sessionId, aliveThreadIds) {
      if (!floatStore.windows.some(w => w.sessionId === sessionId && !aliveThreadIds.has(w.threadId))) return
      mutateFloats(prev => {
        const next = prev.filter(w => w.sessionId !== sessionId || aliveThreadIds.has(w.threadId))
        return next.length === prev.length ? prev : next
      })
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

    function useCatalog() {
      const [state, setState] = useState(catalogStore.state)
      useEffect(() => {
        const sync = () => setState(catalogStore.state)
        const off = subscribeCatalog(sync)
        if (catalogStore.state.status === 'ready') fillMissingModels()
        else loadCatalog().catch(() => {})
        sync()
        return off
      }, [])
      return state
    }

    function loadCatalog() {
      if (catalogStore.promise === null) {
        catalogStore.promise = fetch('/followup/api/catalog', {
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
        }).then((value) => {
          setCatalogState({
            status: 'ready',
            groups: Array.isArray(value.groups) ? value.groups : [],
            default: value.default || null,
            error: null,
            failures: Array.isArray(value.failures) ? value.failures : [],
            imageLimits: value.limits && typeof value.limits === 'object' ? value.limits : null,
          })
          fillMissingModels()
          return value
        }).catch((error) => {
          setCatalogState({ status: 'error', groups: [], default: null, error: messageOf(error), failures: [], imageLimits: null })
          catalogStore.promise = null
          throw error
        })
      }
      return catalogStore.promise
    }

    function ImageView(props) {
      const { image } = props
      const [state, setState] = useState({ status: 'loading', url: '', message: '' })
      useEffect(() => {
        let cancelled = false
        let objectUrl = ''
        setState({ status: 'loading', url: '', message: '' })
        fetch('/followup/api/image', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ref: image, locale: LANG_CODE }),
        }).then(async (response) => {
          let data = null
          try { data = await response.json() } catch { /* non-JSON */ }
          if (!response.ok || !data || data.ok !== true || !data.value || typeof data.value.data !== 'string') {
            const message = data && data.error && typeof data.error.message === 'string'
              ? data.error.message
              : 'HTTP ' + String(response.status)
            throw new Error(message)
          }
          return data.value
        }).then((value) => {
          if (cancelled) return
          const binary = atob(value.data)
          const bytes = new Uint8Array(binary.length)
          for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
          const mediaType = value.ref && typeof value.ref.mediaType === 'string'
            ? value.ref.mediaType
            : (image && image.mediaType ? image.mediaType : 'image/png')
          objectUrl = URL.createObjectURL(new Blob([bytes], { type: mediaType }))
          setState({ status: 'ready', url: objectUrl, message: '' })
        }).catch((error) => {
          if (!cancelled) setState({ status: 'error', url: '', message: messageOf(error) })
        })
        return () => {
          cancelled = true
          if (objectUrl) { try { URL.revokeObjectURL(objectUrl) } catch { /* ignore */ } }
        }
      }, [image && image.attachmentId])
      if (state.status === 'ready') {
        return h('img', {
          src: state.url,
          alt: (image && image.name) || TXT.imageAlt,
          title: (image && image.name) || TXT.imageAlt,
          style: S.msgImage,
        })
      }
      return h('span', { style: S.imageBox, title: state.message || '' },
        state.status === 'error' ? TXT.imageLoadFailed : TXT.imageLoading)
    }

    // ── One follow-up thread view (panel body and, later, floating windows) ──
    function ThreadView(props) {
      const { sessionId, thread, threads, catalog, onNavigate } = props
      const [composer, setComposer] = useState('')
      const [pendingImages, setPendingImages] = useState([])
      const pendingImagesRef = useRef([])
      pendingImagesRef.current = pendingImages
      const fileInputRef = useRef(null)
      const [menu, setMenu] = useState(null)
      const [notice, setNotice] = useState('')
      const [quoteExpanded, setQuoteExpanded] = useState(false)
      const messagesRef = useRef(null)
      const composerRef = useRef(null)
      const menuRef = useRef(null)
      const noticeTimerRef = useRef(null)
      const mountedRef = useRef(true)
      const anchorPendingRef = useRef(false)
      const anchorKeyRef = useRef('')

      const flatModels = useMemo(() => flattenCatalog(catalog.groups), [catalog.groups])
      const messages = thread.messages
      const lastMessage = messages.length ? messages[messages.length - 1] : null
      let latestUserIndex = -1
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === 'user') { latestUserIndex = i; break }
      }
      const parentThread = thread.parentThreadId ? threads.find(t => t.id === thread.parentThreadId) || null : null

      function showNotice(text) {
        setNotice(text)
        if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
        noticeTimerRef.current = setTimeout(() => {
          if (mountedRef.current) setNotice('')
        }, 3200)
      }

      useEffect(() => {
        mountedRef.current = true
        return () => {
          mountedRef.current = false
          if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
          for (const image of pendingImagesRef.current) {
            try { URL.revokeObjectURL(image.previewUrl) } catch { /* ignore */ }
          }
        }
      }, [])

      // Each thread starts with its quoted passage folded into one compact row.
      useEffect(() => {
        setQuoteExpanded(false)
      }, [thread.id])

      // Streaming keeps the newest user question at the top of the transcript
      // when the answer grows past the viewport; the view never follows the
      // bottom of the streaming answer. Stop pinning as soon as the user
      // scrolls manually.
      useEffect(() => {
        const el = messagesRef.current
        if (!el) return
        const key = String(thread.id) + ':' + String(latestUserIndex)
        if (anchorKeyRef.current !== key) {
          anchorKeyRef.current = key
          anchorPendingRef.current = latestUserIndex >= 0
        }
        if (!anchorPendingRef.current) return
        const node = el.querySelector('[data-fu-role="user"][data-fu-msg="' + String(latestUserIndex) + '"]')
        if (!node) return
        const top = node.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 8
        const max = Math.max(0, el.scrollHeight - el.clientHeight)
        const target = Math.max(0, Math.min(top, max))
        if (Math.abs(el.scrollTop - target) > 1) el.scrollTop = target
        if (target >= top - 1) anchorPendingRef.current = false
      }, [thread.id, latestUserIndex, messages.length, lastMessage ? (lastMessage.text || '').length : 0])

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

      // Left-select inside a message shows the nested follow-up toolbar.
      useEffect(() => {
        let raf = 0
        function checkSelection() {
          raf = 0
          const container = messagesRef.current
          if (!container) { setMenu(null); return }
          const selection = typeof window.getSelection === 'function' ? window.getSelection() : null
          if (!selection || selection.rangeCount === 0 || selection.isCollapsed) { setMenu(null); return }
          const text = selection.toString()
          if (!text || !text.trim()) { setMenu(null); return }
          const anchorEl = nodeElement(selection.anchorNode)
          const focusEl = nodeElement(selection.focusNode)
          if (!anchorEl || !focusEl || !container.contains(anchorEl) || !container.contains(focusEl)) { setMenu(null); return }
          const anchorMsg = typeof anchorEl.closest === 'function' ? anchorEl.closest('[data-fu-msg]') : null
          const focusMsg = typeof focusEl.closest === 'function' ? focusEl.closest('[data-fu-msg]') : null
          if (!anchorMsg || !focusMsg || anchorMsg !== focusMsg) { setMenu(null); return }
          let rect = null
          try {
            const range = selection.getRangeAt(0)
            const rects = Array.from(range.getClientRects()).filter(r => r.width > 0 && r.height > 0)
            rect = rects.length ? rects[0] : range.getBoundingClientRect()
          } catch { rect = null }
          if (!rect || (rect.width === 0 && rect.height === 0)) { setMenu(null); return }
          const width = 238
          const height = 44
          const vw = window.innerWidth || 1200
          const vh = window.innerHeight || 800
          const left = Math.max(8, Math.min(Math.round(rect.left), Math.max(8, vw - width - 8)))
          let top = Math.round(rect.top - height - 8)
          if (top < 8) top = Math.min(Math.round(rect.bottom + 8), Math.max(8, vh - height - 8))
          const clipped = clipText(text, MAX_QUOTE_CHARS)
          setMenu(prev => {
            if (prev && prev.x === left && prev.y === top && prev.text === clipped && prev.threadId === thread.id) return prev
            return { x: left, y: top, text: clipped, threadId: thread.id }
          })
        }
        function schedule() {
          if (raf) return
          raf = requestAnimationFrame(checkSelection)
        }
        const onPointerDown = (event) => {
          if (menuRef.current && event.target && menuRef.current.contains(event.target)) return
          setMenu(null)
        }
        const onScrollOrResize = () => setMenu(null)
        document.addEventListener('selectionchange', schedule)
        document.addEventListener('mouseup', schedule, true)
        document.addEventListener('keyup', schedule, true)
        document.addEventListener('pointerdown', onPointerDown, true)
        window.addEventListener('scroll', onScrollOrResize, true)
        window.addEventListener('resize', onScrollOrResize)
        return () => {
          if (raf) cancelAnimationFrame(raf)
          document.removeEventListener('selectionchange', schedule)
          document.removeEventListener('mouseup', schedule, true)
          document.removeEventListener('keyup', schedule, true)
          document.removeEventListener('pointerdown', onPointerDown, true)
          window.removeEventListener('scroll', onScrollOrResize, true)
          window.removeEventListener('resize', onScrollOrResize)
        }
      }, [thread.id])

      function removePendingImage(id) {
        const list = pendingImagesRef.current
        const removed = list.find(image => image.id === id)
        if (removed) { try { URL.revokeObjectURL(removed.previewUrl) } catch { /* ignore */ } }
        setPendingImages(list.filter(image => image.id !== id))
      }

      function addImageFiles(fileList) {
        const files = Array.from(fileList || []).filter(file => file && typeof file.type === 'string' && /^image\//.test(file.type))
        if (files.length === 0) return
        const limits = catalog.imageLimits
        if (!limits || !Array.isArray(limits.mediaTypes) || limits.mediaTypes.length === 0) {
          showNotice(TXT.imageUnavailable)
          return
        }
        const maxCount = Number(limits.maxImagesPerMessage) > 0 ? Number(limits.maxImagesPerMessage) : 4
        const maxBytes = Number(limits.maxImageBytes) > 0 ? Number(limits.maxImageBytes) : 10 * 1024 * 1024
        const maxTotal = Number(limits.maxMessageImageBytes) > 0 ? Number(limits.maxMessageImageBytes) : 20 * 1024 * 1024
        const existing = pendingImagesRef.current
        if (existing.length + files.length > maxCount) { showNotice(TXT.imageTooMany); return }
        let total = existing.reduce((sum, image) => sum + (Number(image.bytes) || 0), 0)
        for (const file of files) {
          if (!limits.mediaTypes.includes(file.type)) { showNotice(TXT.imageTypeUnsupported); return }
          if (file.size > maxBytes) { showNotice(TXT.imageTooLarge); return }
          total += file.size
          if (total > maxTotal) { showNotice(TXT.imageTotalTooLarge); return }
        }
        Promise.all(files.map(readImageFile)).then((loaded) => {
          if (!mountedRef.current) {
            for (const image of loaded) { try { URL.revokeObjectURL(image.previewUrl) } catch { /* ignore */ } }
            return
          }
          setPendingImages(prev => [...prev, ...loaded].slice(0, maxCount))
        }).catch(() => {
          if (mountedRef.current) showNotice(TXT.imageReadFailed)
        })
      }

      function onPickFiles(event) {
        const files = event.target.files ? Array.from(event.target.files) : []
        event.target.value = ''
        addImageFiles(files)
      }

      function openImagePicker() {
        const limits = catalog.imageLimits
        if (!limits || !Array.isArray(limits.mediaTypes) || limits.mediaTypes.length === 0) {
          showNotice(TXT.imageUnavailable)
          return
        }
        if (fileInputRef.current) fileInputRef.current.click()
      }

      function onComposerPaste(event) {
        const items = event.clipboardData && event.clipboardData.items ? Array.from(event.clipboardData.items) : []
        const files = items.filter(item => item.kind === 'file' && /^image\//.test(item.type || ''))
          .map(item => item.getAsFile()).filter(Boolean)
        if (files.length > 0) { event.preventDefault(); addImageFiles(files) }
      }

      function onComposerDrop(event) {
        const files = event.dataTransfer && event.dataTransfer.files ? Array.from(event.dataTransfer.files) : []
        const images = files.filter(file => /^image\//.test(file.type || ''))
        if (images.length > 0) { event.preventDefault(); addImageFiles(images) }
      }

      function onComposerDragOver(event) {
        if (event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files')) event.preventDefault()
      }

      function submit() {
        const pending = pendingImages
        const text = pickSubmitQuestion(thread, composer, pending)
        if (!text && pending.length === 0) return
        if (isThreadStreaming(thread.id)) { showNotice(TXT.busy); return }
        const selectedModel = thread.model && thread.model.provider && thread.model.model
          ? flatModels.find(x => x.provider === thread.model.provider && x.model.id === thread.model.model) || null
          : null
        if (pending.length > 0 && !modelSupportsImages(selectedModel && selectedModel.model)) {
          showNotice(TXT.imageModelUnsupported)
          return
        }
        const encodedImages = pending.map(image => ({ mediaType: image.mediaType, data: image.data, name: image.name }))
        const status = sendQuestion(sessionId, thread.id, text, { encodedImages })
        if (status === 'sent') {
          setComposer('')
          for (const image of pending) { try { URL.revokeObjectURL(image.previewUrl) } catch { /* ignore */ } }
          setPendingImages([])
        } else if (status === 'busy') showNotice(TXT.busy)
        else if (status === 'no-model') showNotice(TXT.modelUnavailable)
      }

      function onComposerKey(event) {
        if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
        if (event.nativeEvent && event.nativeEvent.isComposing) return
        if (event.keyCode === 229) return
        event.preventDefault()
        submit()
      }

      function onThreadKeyDown(event) {
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
        const key = event.key
        if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'PageDown' && key !== 'PageUp') return
        const target = event.target
        const tag = target && target.tagName ? String(target.tagName) : ''
        if (tag === 'SELECT' || tag === 'INPUT' || (target && target.isContentEditable)) return
        if (tag === 'TEXTAREA') {
          // Arrows in an empty composer scroll the transcript; once the user is
          // typing or selecting inside the composer, keep normal caret behavior.
          if (target.value !== '' || target.selectionStart !== target.selectionEnd) return
        }
        const box = messagesRef.current
        if (!box) return
        const max = Math.max(0, box.scrollHeight - box.clientHeight)
        if (max <= 0) return
        anchorPendingRef.current = false
        const step = key === 'PageDown' || key === 'PageUp'
          ? Math.max(48, box.clientHeight * 0.85)
          : 52
        const dir = key === 'ArrowDown' || key === 'PageDown' ? 1 : -1
        const before = box.scrollTop
        box.scrollTop = Math.max(0, Math.min(max, before + dir * step))
        if (box.scrollTop !== before) event.preventDefault()
      }

      function followQuote(parentThreadId, rawText, inFloat) {
        const child = createThread(sessionId, { quote: rawText, parentThreadId })
        if (!child) return
        setMenu(null)
        try { window.getSelection()?.removeAllRanges() } catch { /* ignore */ }
        if (inFloat) {
          openFloat(sessionId, child.id)
          focusThreadComposer(child.id)
          return
        }
        if (typeof onNavigate === 'function') onNavigate(child.id)
        if (sessionId !== undefined) focusThreadComposer(child.id)
        requestAnimationFrame(() => {
          try { if (composerRef.current) composerRef.current.focus() } catch { /* ignore */ }
        })
      }

      const streamingHere = isThreadStreaming(thread.id)
      const busy = streamingHere
      const currentKey = thread.model && thread.model.provider
        ? thread.model.provider + '\u0001' + thread.model.model
        : ''
      const currentModelItem = flatModels.find(x => x.key === currentKey) || null
      const supportsImages = modelSupportsImages(currentModelItem && currentModelItem.model)
      const efforts = currentModelItem && currentModelItem.model.reasoning && Array.isArray(currentModelItem.model.reasoning.efforts)
        ? currentModelItem.model.reasoning.efforts
        : []
      const modelIssue = catalog.status === 'error'
        ? catalog.error
        : catalog.status === 'ready' && flatModels.length === 0 && catalog.failures.length > 0
          ? catalog.failures.map(f => f.message || f.name || 'error').join('; ')
          : ''

      const messageNodes = messages.map((message, index) => {
        const isAssistant = message.role === 'assistant'
        const isLast = index === messages.length - 1
        const streaming = isAssistant && message.status === 'streaming'
        const hasText = typeof message.text === 'string' && message.text.trim() !== ''
        const emptyDone = isAssistant && message.status === 'done' && !hasText
        const text = hasText ? message.text : (streaming ? '…' : '')
        const meta = isAssistant ? modelMetaOf(message.modelUsed, flatModels) : ''
        const statusLabel = streaming
          ? TXT.streaming
          : message.status === 'stopped' ? TXT.stopped : ''
        return h('div', {
          key: String(message.createdAt || 0) + ':' + String(index),
          'data-fu-msg': String(index),
          'data-fu-role': isAssistant ? 'assistant' : 'user',
          style: { ...S.msg, ...(isAssistant ? S.msgAssistantRow : S.msgUserRow) },
        },
          h('div', { style: S.msgRole }, isAssistant ? TXT.assistant : TXT.you),
          isAssistant
            ? (MarkdownText
                ? h('div', { style: S.msgAssistantMd }, h(MarkdownText, { text, streaming, labels: MD_LABELS }))
                : h('div', { style: S.msgAssistant }, text))
            : h('div', { style: S.msgUser },
                h('div', { style: S.msgUserText }, text),
                Array.isArray(message.images) && message.images.length > 0
                  ? h('div', { style: S.msgImages },
                      message.images.map((image, imageIndex) => h(ImageView, {
                        key: String((image && image.attachmentId) || imageIndex),
                        image,
                      })),
                    )
                  : null,
              ),
          isAssistant
            ? h('div', { style: S.meta },
                meta,
                statusLabel ? (meta ? ' · ' : '') + statusLabel : '',
                ((message.status === 'error' || emptyDone) && isLast)
                  ? h('div', null,
                      h('div', { style: S.error }, message.error || (emptyDone ? TXT.legacyEmpty : TXT.error)),
                      h(Btn, { onClick: () => retryThread(sessionId, thread.id), style: { marginTop: 4, padding: '2px 8px', fontSize: 12 } }, TXT.retry))
                  : null,
                (message.status === 'stopped' && isLast && message.text && message.text.trim() !== '')
                  ? h('div', null, h(Btn, { onClick: () => retryThread(sessionId, thread.id), style: { marginTop: 4, padding: '2px 8px', fontSize: 12 } }, TXT.retry))
                  : null)
            : null,
        )
      })

      const modelOptions = []
      if (currentKey && !currentModelItem) {
        const label = (thread.model.provider || '?') + ' / ' + (thread.model.model || '?') + TXT.staleModel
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
        : (thread.model && thread.model.reasoningEffort && efforts.some(e => e.id === thread.model.reasoningEffort)
            ? thread.model.reasoningEffort : '')

      const menuNode = menu ? (() => {
        const width = 238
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
            onClick: () => followQuote(menu.threadId, menu.text, false),
            style: { padding: '3px 10px' },
          }, TXT.ask),
          h(Btn, {
            onPointerDown: (e) => { e.preventDefault() },
            onClick: () => followQuote(menu.threadId, menu.text, true),
            style: { padding: '3px 10px' },
          }, TXT.askFloat),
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

      const threadNode = h('div', {
        style: S.threadWrap,
        'data-dsh-followup-thread': thread.id,
        onKeyDown: onThreadKeyDown,
      },
        h('div', { style: S.threadHead },
          parentThread
            ? h('div', { style: { marginBottom: 4 } },
                h(Btn, { onClick: () => { if (typeof onNavigate === 'function') onNavigate(parentThread.id); setMenu(null) } }, '↑ ' + TXT.parent))
            : null,
          thread.quote
            ? h('div', { style: S.quote, 'data-dsh-followup-quote': quoteExpanded ? 'open' : 'closed' },
                h('div', { style: S.quoteHead },
                  h('span', { style: S.quoteLabel }, TXT.quote),
                  !quoteExpanded
                    ? h('span', { style: S.quoteSummary }, clipText(String(thread.quote).replace(/\s+/g, ' ').trim(), 120))
                    : null,
                  h(Btn, {
                    onClick: () => setQuoteExpanded(prev => !prev),
                    title: quoteExpanded ? TXT.quoteCollapseTitle : TXT.quoteExpandTitle,
                    'aria-expanded': quoteExpanded,
                    'data-dsh-followup-quote-toggle': '',
                    style: S.quoteToggle,
                  }, quoteExpanded ? TXT.collapseQuote : TXT.expandQuote),
                ),
                quoteExpanded ? h('div', { style: S.quoteText }, thread.quote) : null,
              )
            : h('div', { style: { fontSize: 11, color: C.text2 } }, TXT.direct),
        ),
        h('div', {
          ref: messagesRef,
          style: { ...S.messages, outline: 'none' },
          tabIndex: 0,
          'data-dsh-followup-messages': '',
          onWheel: () => { anchorPendingRef.current = false },
          onTouchMove: () => { anchorPendingRef.current = false },
          onPointerDown: () => { anchorPendingRef.current = false },
        },
          messages.length > 0
            ? messageNodes
            : h('div', { style: S.hint }, thread.quote ? TXT.newHint : TXT.directHint),
        ),
        pendingImages.length > 0
          ? h('div', { style: S.imageStrip },
              pendingImages.map(image => h('div', { key: image.id, style: S.thumb },
                h('img', { src: image.previewUrl, alt: image.name || TXT.imageAlt, style: S.thumbImg }),
                h('button', {
                  type: 'button',
                  title: TXT.removeImage,
                  onClick: () => removePendingImage(image.id),
                  style: S.thumbRemove,
                }, '×'),
              )),
            )
          : null,
        pendingImages.length > 0 && !supportsImages
          ? h('div', { style: { ...S.notice, color: C.warn } }, TXT.imageModelUnsupported)
          : null,
        notice ? h('div', { style: S.notice }, notice) : null,
        h('div', { style: S.composerRow, onDragOver: onComposerDragOver, onDrop: onComposerDrop },
          h('input', {
            ref: fileInputRef,
            type: 'file',
            accept: (catalog.imageLimits && Array.isArray(catalog.imageLimits.mediaTypes) && catalog.imageLimits.mediaTypes.length > 0
              ? catalog.imageLimits.mediaTypes
              : ['image/png', 'image/jpeg', 'image/webp', 'image/gif']).join(','),
            multiple: true,
            style: { display: 'none' },
            onChange: onPickFiles,
          }),
          h(Btn, {
            onClick: openImagePicker,
            disabled: busy,
            title: TXT.addImage,
            style: S.attachBtn,
          }, TXT.addImage),
          h('textarea', {
            ref: composerRef,
            value: composer,
            rows: 2,
            placeholder: thread.quote && thread.quote.trim() ? TXT.quotedPlaceholder : TXT.inputPlaceholder,
            onChange: (event) => setComposer(event.target.value),
            onKeyDown: onComposerKey,
            onPaste: onComposerPaste,
            style: S.textarea,
          }),
          streamingHere
            ? h(Btn, { onClick: () => stopThread(thread.id), style: S.sendBtn }, TXT.stop)
            : h(Btn, { primary: true, disabled: busy, onClick: submit, style: S.sendBtn }, TXT.send),
        ),
        h('div', { style: S.modelRow },
          h('span', { style: S.smallLabel }, TXT.model),
          h('select', {
            value: modelSelectValue,
            disabled: busy || (catalog.status === 'loading' && flatModels.length === 0),
            onChange: (event) => selectThreadModel(sessionId, thread.id, event.target.value),
            style: { ...S.select, flex: '1 1 140px' },
            title: TXT.model,
          }, modelOptions),
          h('span', { style: S.smallLabel }, TXT.effort),
          h('select', {
            value: effortValue,
            disabled: busy || efforts.length === 0,
            onChange: (event) => selectThreadEffort(sessionId, thread.id, event.target.value === '__none__' ? '' : event.target.value),
            style: { ...S.select, flex: '0 1 110px' },
            title: efforts.length === 0 ? TXT.effortUnsupported : TXT.effort,
          }, effortOptions),
          modelIssue ? h('div', { style: { width: '100%', color: C.warn, fontSize: 12 } }, TXT.modelLoadFailed + modelIssue) : null,
        ),
      )
      // The selection toolbar goes to document.body too: a lower-z float must not be able
      // to cover the toolbar of the float that currently has the selection.
      return h(React.Fragment, null,
        threadNode,
        menuNode ? (createPortal && document.body ? createPortal(menuNode, document.body) : menuNode) : null,
      )
    }

    // ── Floating windows (shell.overlay entry) ──────────────────────────────
    function FloatWindow(props) {
      const { win, catalog } = props
      const threads = useThreads(win.sessionId)
      const thread = threads.find(t => t.id === win.threadId) || null
      const cleanupRef = useRef(null)
      const surfaceRef = useRef(null)
      const zoomPercent = useZoomValue('float')
      useZoomWheel(surfaceRef, 'float', !!thread)

      const [geometry, setGeometry] = useState(() => fitFloatGeometry(win.x, win.y, win.w, win.h))

      useEffect(() => {
        if (!thread) closeFloat(win.id)
      }, [thread, win.id])

      useEffect(() => {
        let cancelled = false
        let raf = 0
        const timers = []

        const settle = () => {
          if (cancelled || cleanupRef.current) return
          const next = fitFloatGeometry(win.x, win.y, win.w, win.h)
          setGeometry((prev) => (
            prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h ? prev : next
          ))
          if (next.x !== win.x || next.y !== win.y || next.w !== win.w || next.h !== win.h) {
            updateFloatGeometry(win.id, next)
          }
        }

        const schedule = () => {
          if (cancelled || raf) return
          if (typeof window.requestAnimationFrame !== 'function') { settle(); return }
          raf = window.requestAnimationFrame(() => {
            raf = 0
            settle()
          })
        }

        window.addEventListener('resize', schedule)
        settle()
        if (typeof window.requestAnimationFrame === 'function') {
          raf = window.requestAnimationFrame(() => {
            raf = 0
            settle()
          })
        }
        // Re-check once the first layout pass settles after a page or session switch.
        timers.push(window.setTimeout(settle, 120))
        timers.push(window.setTimeout(settle, 500))
        return () => {
          cancelled = true
          window.removeEventListener('resize', schedule)
          for (const timer of timers) window.clearTimeout(timer)
          if (raf && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(raf)
        }
      }, [win.id, win.x, win.y, win.w, win.h])

      useEffect(() => () => { if (cleanupRef.current) cleanupRef.current() }, [])

      function beginGesture(event, mode) {
        if (event.button !== undefined && event.button !== 0) return
        if (mode === 'move' && event.target && typeof event.target.closest === 'function' && event.target.closest('button')) return
        event.preventDefault()
        event.stopPropagation()
        focusFloat(win.id)
        const start = {
          px: event.clientX, py: event.clientY,
          x: geometry.x, y: geometry.y, w: geometry.w, h: geometry.h,
        }
        let latest = { x: start.x, y: start.y, w: start.w, h: start.h }
        const onMove = (ev) => {
          const dx = ev.clientX - start.px
          const dy = ev.clientY - start.py
          const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280
          const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
          let x = start.x
          let y = start.y
          let w = start.w
          let h = start.h
          if (mode === 'move') {
            x = clampNumber(start.x + dx, 0, Math.max(0, vw - w))
            y = clampNumber(start.y + dy, 0, Math.max(0, vh - h))
          } else {
            if (mode.includes('e')) w = clampNumber(start.w + dx, FLOAT_MIN_W, Math.max(FLOAT_MIN_W, vw - start.x))
            if (mode.includes('s')) h = clampNumber(start.h + dy, FLOAT_MIN_H, Math.max(FLOAT_MIN_H, vh - start.y))
            if (mode.includes('w')) {
              const right = start.x + start.w
              x = clampNumber(start.x + dx, Math.min(0, right - FLOAT_MIN_W), right - FLOAT_MIN_W)
              w = right - x
            }
            if (mode.includes('n')) {
              const bottom = start.y + start.h
              y = clampNumber(start.y + dy, Math.min(0, bottom - FLOAT_MIN_H), bottom - FLOAT_MIN_H)
              h = bottom - y
            }
          }
          latest = { x, y, w, h }
          setGeometry((prev) => (prev.x === x && prev.y === y && prev.w === w && prev.h === h ? prev : latest))
        }
        const finish = () => {
          document.removeEventListener('pointermove', onMove)
          document.removeEventListener('pointerup', finish)
          document.removeEventListener('pointercancel', finish)
          cleanupRef.current = null
          setGeometry(latest)
          updateFloatGeometry(win.id, latest)
        }
        cleanupRef.current = () => {
          document.removeEventListener('pointermove', onMove)
          document.removeEventListener('pointerup', finish)
          document.removeEventListener('pointercancel', finish)
        }
        document.addEventListener('pointermove', onMove)
        document.addEventListener('pointerup', finish)
        document.addEventListener('pointercancel', finish)
      }

      if (!thread) return null

      const headerPadding = floatHeaderPadding(geometry)
      const handles = [
        { mode: 'n', style: { top: 0, left: 12, right: 12, height: 6, cursor: 'ns-resize' } },
        { mode: 's', style: { bottom: 0, left: 12, right: 12, height: 6, cursor: 'ns-resize' } },
        { mode: 'e', style: { right: 0, top: 12, bottom: 12, width: 6, cursor: 'ew-resize' } },
        { mode: 'w', style: { left: 0, top: 12, bottom: 12, width: 6, cursor: 'ew-resize' } },
        { mode: 'nw', style: { left: 0, top: 0, width: 12, height: 12, cursor: 'nwse-resize' } },
        { mode: 'ne', style: { right: 0, top: 0, width: 12, height: 12, cursor: 'nesw-resize' } },
        { mode: 'sw', style: { left: 0, bottom: 0, width: 12, height: 12, cursor: 'nesw-resize' } },
        { mode: 'se', style: { right: 0, bottom: 0, width: 12, height: 12, cursor: 'nwse-resize' } },
      ]

      return h('section', {
        'data-dsh-followup-float': win.id,
        ref: surfaceRef,
        onPointerDownCapture: () => { focusFloat(win.id) },
        onFocusCapture: () => { focusFloat(win.id) },
        style: {
          position: 'fixed', left: geometry.x, top: geometry.y, width: geometry.w, height: geometry.h,
          display: 'flex', flexDirection: 'column', minWidth: FLOAT_MIN_W, minHeight: FLOAT_MIN_H,
          background: C.bg, color: C.text, border: '1px solid ' + C.border2, borderRadius: 10,
          boxShadow: '0 12px 40px rgba(0,0,0,0.32)', overflow: 'hidden',
          zIndex: FLOAT_Z_BASE + (win.z || 0), pointerEvents: 'auto', boxSizing: 'border-box',
          // The desktop title bar/window-drag region can extend over the top of the
          // web content. Mark the float as interactive chrome so it keeps receiving
          // pointer events even when it sits over the DSH caption/menu area.
          WebkitAppRegion: 'no-drag', appRegion: 'no-drag',
        },
      },
        h('div', { 'data-dsh-followup-zoom': 'float', style: zoomSurfaceStyle(zoomPercent) },
          h('header', {
            style: {
              display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px',
              paddingLeft: headerPadding.left, paddingRight: headerPadding.right, flexShrink: 0,
              borderBottom: '1px solid ' + C.border1, background: C.layer1, userSelect: 'none', cursor: 'move',
            },
            onPointerDown: (event) => { beginGesture(event, 'move') },
          },
            h('span', { style: { color: C.text2, fontSize: 13, lineHeight: 1, flexShrink: 0 } }, '⠿'),
            h('div', {
              style: {
                flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600,
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              },
            }, threadLabel(thread)),
            h(Btn, {
              onClick: () => closeFloat(win.id),
              title: TXT.close,
              style: { padding: '1px 7px', fontSize: 11, cursor: 'pointer' },
            }, '×'),
          ),
          h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
            h(ThreadView, {
              key: thread.id,
              sessionId: win.sessionId,
              thread,
              threads,
              catalog,
              onNavigate: (threadId) => {
                setFloatThread(win.id, threadId)
                focusThreadComposer(threadId)
              },
            }),
          ),
        ),
        ...handles.map(handle => h('div', {
          key: handle.mode,
          'data-dsh-followup-resize': handle.mode,
          'aria-hidden': true,
          onPointerDown: (event) => { beginGesture(event, handle.mode) },
          style: { position: 'absolute', zIndex: 30, touchAction: 'none', ...handle.style },
        })),
      )
    }

    // Native dockkit tab dragging only fades the dragged tab (opacity .5) and creates no
    // drag image. When OUR tab leaves every dockkit surface, show a small window-shaped
    // ghost under the pointer so the user can tell a floating window is about to be made.
    // This only observes; it never cancels or stops native pointer events.
    function installTabDragFeedback() {
      if (typeof document === 'undefined' || typeof window === 'undefined') return () => {}
      let ghost = null
      const removeGhost = () => {
        if (ghost !== null) {
          try { ghost.remove() } catch { /* ignore */ }
          ghost = null
        }
      }
      const placeGhost = (clientX, clientY) => {
        if (ghost === null) return
        const width = 280
        const height = 92
        const x = Math.max(8, Math.min(clientX + 16, window.innerWidth - width - 8))
        const y = Math.max(8, Math.min(clientY + 16, window.innerHeight - height - 8))
        ghost.style.left = x + 'px'
        ghost.style.top = y + 'px'
      }
      const makeGhost = () => {
        if (ghost !== null) return
        const card = document.createElement('div')
        card.setAttribute('data-dsh-followup-drag-ghost', '')
        card.setAttribute('aria-hidden', 'true')
        Object.assign(card.style, {
          position: 'fixed', left: '0px', top: '0px', width: '280px', boxSizing: 'border-box',
          padding: '9px 12px 10px', display: 'flex', flexDirection: 'column', gap: '4px',
          borderRadius: '12px', border: '1px solid var(--dsw-alias-brand-primary, #7aa7ff)',
          background: 'var(--dsw-alias-bg-overlay, ' + C.bg + ')',
          color: 'var(--dsw-alias-label-primary, ' + C.text + ')',
          boxShadow: '0 16px 44px rgba(0,0,0,0.35)',
          fontFamily: 'inherit', fontSize: '12px', lineHeight: '1.4',
          pointerEvents: 'none', zIndex: String(FLOAT_Z_BASE + 999999),
          transform: 'rotate(-0.6deg)',
        })
        const head = document.createElement('div')
        Object.assign(head.style, { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' })
        const title = document.createElement('span')
        title.textContent = '❐ ' + TXT.tabTitle
        Object.assign(title.style, { fontWeight: '600', fontSize: '13px' })
        const chip = document.createElement('span')
        chip.textContent = TXT.dragGhostBadge
        Object.assign(chip.style, {
          padding: '1px 8px', borderRadius: '999px', fontSize: '11px',
          background: 'var(--dsw-alias-brand-primary, ' + C.primary + ')',
          color: 'var(--dsw-alias-label-primary-foreground, ' + C.onPrimary + ')',
        })
        head.appendChild(title)
        head.appendChild(chip)
        const body = document.createElement('div')
        body.textContent = TXT.dragGhostBody
        Object.assign(body.style, {
          color: 'var(--dsw-alias-label-secondary, ' + C.sub + ')',
          borderTop: '1px dashed var(--dsw-alias-border-l2, ' + C.border2 + ')',
          paddingTop: '4px',
        })
        card.appendChild(head)
        card.appendChild(body)
        ghost = card
        ;(document.body || document.documentElement).appendChild(card)
      }
      const insideAnyDockSurface = (clientX, clientY) => {
        const surfaces = document.querySelectorAll('[data-dockkit-surface]')
        for (const surface of surfaces) {
          const rect = surface.getBoundingClientRect()
          if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) return true
        }
        return false
      }
      const onPointerDown = (event) => {
        if (event.button !== 0 || typeof event.pointerId !== 'number') return
        const target = event.target
        if (!(target instanceof Element)) return
        const tab = target.closest('[data-dockkit-tab]')
        if (tab === null || tab.querySelector('[data-dsh-followup-tab-title]') === null) return
        const pointerId = event.pointerId
        const startX = event.clientX
        const startY = event.clientY
        let started = false
        const onPointerMove = (moveEvent) => {
          if (moveEvent.pointerId !== pointerId) return
          if (!started) {
            const dx = moveEvent.clientX - startX
            const dy = moveEvent.clientY - startY
            if (dx * dx + dy * dy < 36) return
            started = true
          }
          if (insideAnyDockSurface(moveEvent.clientX, moveEvent.clientY)) {
            removeGhost()
            return
          }
          makeGhost()
          placeGhost(moveEvent.clientX, moveEvent.clientY)
        }
        const finish = (finishEvent) => {
          if (finishEvent !== undefined && finishEvent.pointerId !== pointerId) return
          window.removeEventListener('pointermove', onPointerMove, true)
          window.removeEventListener('pointerup', finish, true)
          window.removeEventListener('pointercancel', finish, true)
          window.removeEventListener('blur', finish, true)
          removeGhost()
        }
        window.addEventListener('pointermove', onPointerMove, true)
        window.addEventListener('pointerup', finish, true)
        window.addEventListener('pointercancel', finish, true)
        window.addEventListener('blur', finish, true)
      }
      window.addEventListener('pointerdown', onPointerDown, true)
      return () => {
        window.removeEventListener('pointerdown', onPointerDown, true)
        removeGhost()
      }
    }

    // Native capture listener: portals rendered by React can miss React's own
    // delegated capture handlers in some hosts, and a native pointerdown also
    // fires for scrollbars, drag handles and text selection. Whatever part of a
    // floating window is clicked or focused, raise that window immediately.
    function installFloatFocus() {
      if (typeof document === 'undefined') return () => {}
      const raise = (event) => {
        const target = event.target
        const el = target && typeof target.closest === 'function'
          ? target.closest('[data-dsh-followup-float]')
          : null
        if (!el) return
        const id = el.getAttribute('data-dsh-followup-float')
        if (id) focusFloat(id, el)
      }
      document.addEventListener('pointerdown', raise, true)
      document.addEventListener('mousedown', raise, true)
      document.addEventListener('focusin', raise, true)
      return () => {
        document.removeEventListener('pointerdown', raise, true)
        document.removeEventListener('mousedown', raise, true)
        document.removeEventListener('focusin', raise, true)
      }
    }

    function FloatsOverlay(props) {
      const allWindows = useFloats()
      const catalog = useCatalog()
      const api = props && props.sessionApi ? props.sessionApi : null
      const [sessionId, setSessionId] = useState(() => (api ? api.read() : null))
      useEffect(() => {
        if (!api) return undefined
        const sync = () => setSessionId(api.read())
        let off = null
        try { off = api.subscribe(sync) } catch (error) {
          console.warn('[dsh-followup] watching the current session failed:', error)
        }
        sync()
        return () => {
          if (typeof off === 'function') {
            try { off() } catch { /* ignore */ }
          }
        }
      }, [api])
      // Plugin-created floats belong to the Session whose thread they quote.
      // Keep them persisted while another Session is open, but only show the
      // floats of the Session currently on screen.
      const windows = sessionId === null ? [] : allWindows.filter(win => win.sessionId === sessionId)
      if (windows.length === 0) return null
      // Ascending z order keeps DOM order aligned with stacking order; each
      // window still carries its own inline z-index and clicking raises it.
      const ordered = windows.slice().sort((a, b) => (a.z || 0) - (b.z || 0))
      const content = h(React.Fragment, null, ordered.map(win => h(FloatWindow, { key: win.id, win, catalog })))
      if (createPortal && typeof document !== 'undefined' && document.body) return createPortal(content, document.body)
      return content
    }

    // A sidebar file preview renders Markdown, highlighted code, plain text and
    // PDF text directly in the page. Selections there have no conversation
    // marker or native quote surface, so accept only DOM selections inside the
    // rendered document body of a text preview (never its toolbar/navigator).
    // Two viewers are supported: DSH's built-in document preview and the
    // dsh-better-sidebar「文件」panel (including its Markdown preview and the
    // CodeMirror editor used for code/text files).
    function sidebarPreviewSurface(anchorEl, focusEl) {
      const preview = anchorEl.closest('[data-document-preview]')
      if (preview && typeof preview.contains === 'function' && preview.contains(focusEl)) {
        const body = preview.querySelector('[data-textpreview-body]')
        if (body && body.contains(anchorEl) && body.contains(focusEl)) return 'document'
      }
      const editor = anchorEl.closest('[data-sidebar-surface="editor"]')
      if (editor && typeof editor.contains === 'function' && editor.contains(focusEl)) return 'better-sidebar'
      return null
    }

    function sidebarPreviewSelection(selection, sessionId, text) {
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null
      if (typeof sessionId !== 'string' || sessionId === '') return null
      if (!text || !text.trim()) return null
      const anchorEl = nodeElement(selection.anchorNode)
      const focusEl = nodeElement(selection.focusNode)
      if (!anchorEl || !focusEl || typeof anchorEl.closest !== 'function') return null
      if (anchorEl.closest('[data-dsh-followup], [data-dsh-followup-float]')) return null
      const surface = sidebarPreviewSurface(anchorEl, focusEl)
      if (!surface) return null
      if (anchorEl.closest('button, input, textarea, select, [role="button"]')) return null
      // A Markdown preview is ordinary rendered text. In the better-sidebar
      // viewer, selections inside the CodeMirror content are accepted too;
      // other editable fields (for example a search box) are not.
      const editable = anchorEl.closest('[contenteditable="true"]')
      if (editable && (surface !== 'better-sidebar' || !editable.closest('.cm-editor'))) return null
      let range = null
      let rects = []
      try {
        range = selection.getRangeAt(0)
        rects = Array.from(range.getClientRects()).filter(r => r && r.width > 0 && r.height > 0)
        if (rects.length === 0) {
          const only = range.getBoundingClientRect()
          if (only && only.width > 0 && only.height > 0) rects = [only]
        }
      } catch {
        return null
      }
      if (rects.length === 0) return null
      let left = Infinity
      let top = Infinity
      let right = -Infinity
      let bottom = -Infinity
      for (const rect of rects) {
        if (rect.left < left) left = rect.left
        if (rect.top < top) top = rect.top
        if (rect.right > right) right = rect.right
        if (rect.bottom > bottom) bottom = rect.bottom
      }
      if (!(right > left && bottom > top)) return null
      return {
        sessionId,
        rect: {
          left: Math.round(left),
          top: Math.round(top),
          right: Math.round(right),
          bottom: Math.round(bottom),
          width: Math.round(right - left),
          height: Math.round(bottom - top),
        },
      }
    }

    // ── Selection entry in the main chat and sidebar text previews ──────────
    // In chat it sits right next to the native 「引用文本」 pill and is visible
    // only while the native text-interaction surface is showing for a valid
    // chat selection. In a sidebar file preview it floats below/above the
    // selected text instead.
    function ChatSelectionBar(props) {
      const { opener, sessionApi } = props
      const [bar, setBar] = useState(null)
      const barRef = useRef(null)
      const lastKeyRef = useRef('')
      const pressingRef = useRef(false)

      useEffect(() => {
        let raf = 0
        let poll = 0
        function clear() {
          if (lastKeyRef.current !== '') {
            lastKeyRef.current = ''
            setBar(null)
          }
        }
        function check() {
          // The native 「引用文本」 surface hides as soon as pointerdown reaches
          // the document. While the user is pressing our button, keep the bar
          // mounted so pointerdown → pointerup → click can complete.
          if (pressingRef.current) return
          try {
            const selection = typeof window.getSelection === 'function' ? window.getSelection() : null
            if (!selection || selection.rangeCount === 0 || selection.isCollapsed) { clear(); return }
            const text = selection.toString()
            if (!text || !text.trim()) { clear(); return }
            const anchorEl = nodeElement(selection.anchorNode)
            const focusEl = nodeElement(selection.focusNode)
            if (!anchorEl || !focusEl) { clear(); return }
            if (typeof anchorEl.closest === 'function' && anchorEl.closest('[data-dsh-followup], [data-dsh-followup-float]')) { clear(); return }
            const conv = typeof anchorEl.closest === 'function' ? anchorEl.closest('[data-conversation-session]') : null
            if (conv && conv.contains(focusEl)) {
              const sessionId = conv.getAttribute('data-conversation-session')
              if (!sessionId) { clear(); return }
              const surface = Array.from(conv.querySelectorAll('[data-text-interaction-surface]')).find((el) => {
                if (el.style.visibility === 'hidden' || el.style.visibility === 'collapse') return false
                const r = el.getBoundingClientRect()
                return r.width > 0 && r.height > 0
              })
              if (!surface) { clear(); return }
              const rect = surface.getBoundingClientRect()
              const key = sessionId + '\n' + text + '\n' + Math.round(rect.left) + ',' + Math.round(rect.top) + ',' + Math.round(rect.width) + ',' + Math.round(rect.height)
              if (key === lastKeyRef.current) return
              lastKeyRef.current = key
              setBar({
                key,
                anchorLeft: Math.round(rect.left),
                left: Math.round(rect.right + 6),
                top: Math.round(rect.top + rect.height / 2),
                sessionId,
                text: clipText(text, MAX_QUOTE_CHARS),
              })
              return
            }
            let currentSessionId = ''
            try {
              currentSessionId = sessionApi && typeof sessionApi.read === 'function' ? sessionApi.read() : ''
            } catch { currentSessionId = '' }
            const preview = sidebarPreviewSelection(selection, currentSessionId, text)
            if (!preview) { clear(); return }
            const rect = preview.rect
            const key = 'preview\n' + preview.sessionId + '\n' + text + '\n' + rect.left + ',' + rect.top + ',' + rect.right + ',' + rect.bottom
            if (key === lastKeyRef.current) return
            lastKeyRef.current = key
            setBar({
              key,
              mode: 'preview',
              fileRect: rect,
              anchorLeft: rect.left,
              left: Math.round(rect.right + 6),
              top: Math.round(rect.bottom + 18),
              sessionId: preview.sessionId,
              text: clipText(text, MAX_QUOTE_CHARS),
            })
          } catch { /* ignore */ }
        }
        function schedule() {
          if (raf) return
          raf = requestAnimationFrame(() => { raf = 0; check() })
        }
        const onPointerDown = (event) => {
          if (barRef.current && event.target && barRef.current.contains(event.target)) {
            pressingRef.current = true
            return
          }
          pressingRef.current = false
          schedule()
        }
        const onPointerRelease = () => {
          if (!pressingRef.current) return
          pressingRef.current = false
          schedule()
        }
        const onKeyDown = (event) => { if (event.key === 'Escape') clear() }
        document.addEventListener('selectionchange', schedule)
        document.addEventListener('pointerup', onPointerRelease, true)
        document.addEventListener('pointercancel', onPointerRelease, true)
        document.addEventListener('keyup', schedule, true)
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('scroll', schedule, true)
        window.addEventListener('resize', schedule)
        poll = window.setInterval(check, 150)
        check()
        return () => {
          if (raf) cancelAnimationFrame(raf)
          if (poll) clearInterval(poll)
          pressingRef.current = false
          document.removeEventListener('selectionchange', schedule)
          document.removeEventListener('pointerup', onPointerRelease, true)
          document.removeEventListener('pointercancel', onPointerRelease, true)
          document.removeEventListener('keyup', schedule, true)
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
          window.removeEventListener('scroll', schedule, true)
          window.removeEventListener('resize', schedule)
        }
      }, [])

      useLayoutEffect(() => {
        if (!bar || !barRef.current) return
        const measured = barRef.current.getBoundingClientRect()
        const width = measured.width
        const vw = window.innerWidth || 1280
        let left = bar.left
        let top = bar.top
        if (bar.mode === 'preview' && bar.fileRect) {
          const height = measured.height
          const vh = window.innerHeight || 800
          if (left + width > vw - 8) left = bar.fileRect.right - width
          left = Math.min(Math.max(8, left), Math.max(8, vw - width - 8))
          if (top + height / 2 > vh - 8) top = Math.round(bar.fileRect.top - 8 - height / 2)
          top = Math.max(Math.round(8 + height / 2), top)
        } else if (left + width > vw - 8) {
          left = Math.max(8, bar.anchorLeft - width - 6)
        }
        if (left !== bar.left || top !== bar.top) {
          setBar(prev => (prev && prev.key === bar.key && (prev.left !== left || prev.top !== top) ? { ...prev, left, top } : prev))
        }
      }, [bar])

      if (!bar) return null

      function runAction(kind) {
        if (!opener) {
          pressingRef.current = false
          return
        }
        const fn = kind === 'float' ? opener.openFloat : opener.open
        if (typeof fn !== 'function') {
          pressingRef.current = false
          return
        }
        const current = bar
        if (!current) return
        pressingRef.current = false
        try { window.getSelection()?.removeAllRanges() } catch { /* ignore */ }
        lastKeyRef.current = ''
        setBar(null)
        try {
          fn.call(opener, current.sessionId, current.text)
        } catch (error) {
          console.warn('[dsh-followup] opening the follow-up failed:', error)
        }
      }

      const pillStyle = {
        padding: '5px 10px', margin: 0, border: 'none', borderRadius: 999,
        background: 'var(--dsw-alias-button-floating-fill, ' + C.layer2 + ')',
        color: 'var(--dsw-alias-label-primary, ' + C.text + ')',
        font: 'inherit', fontSize: 13, lineHeight: '20px', cursor: 'pointer', whiteSpace: 'nowrap',
        boxShadow: '0 2px 8px rgba(0,0,0,0.18)', pointerEvents: 'auto',
      }

      // The overlay slot lives in a low stacking context below dockkit's
      // floating panes. Portal the bar to <body> so it stays above a file
      // preview dragged out of the sidebar, not hidden underneath it.
      const node = h('div', {
        ref: barRef,
        onPointerDown: (event) => { event.preventDefault() },
        style: {
          position: 'fixed', left: bar.left, top: bar.top, transform: 'translateY(-50%)',
          zIndex: 2147483000, display: 'flex', alignItems: 'center', gap: 4, pointerEvents: 'auto',
        },
      },
        h('button', {
          type: 'button',
          key: 'sidebar',
          title: TXT.tabDesc,
          onClick: () => runAction('sidebar'),
          style: pillStyle,
        }, TXT.askSidebar),
        h('button', {
          type: 'button',
          key: 'float',
          title: TXT.askFloat,
          onClick: () => runAction('float'),
          style: pillStyle,
        }, TXT.askFloat),
      )
      if (createPortal && typeof document !== 'undefined' && document.body) return createPortal(node, document.body)
      return node
    }

    // ── The right-sidebar panel ─────────────────────────────────────────────
    function Panel(props) {
      const { sessionId, params, revision, opener } = props
      const threads = useThreads(sessionId)
      const threadsRef = useRef(threads)
      threadsRef.current = threads
      const catalog = useCatalog()
      const [activeId, setActiveId] = useState(() => {
        const list = getThreads(sessionId)
        return list.length ? pickLatestThreadId(list) : null
      })
      const [historyOpen, setHistoryOpen] = useState(false)
      const [focusTick, setFocusTick] = useState(0)
      const processedRef = useRef(new Set())
      const composerFocusRef = useRef(0)
      const rootRef = useRef(null)
      const zoomPercent = useZoomValue('sidebar')
      useZoomWheel(rootRef, 'sidebar', true)

      const active = useMemo(() => threads.find(t => t.id === activeId) || null, [threads, activeId])

      useEffect(() => {
        if (activeId && threads.some(t => t.id === activeId)) return
        if (activeId !== null) setActiveId(threads.length ? pickLatestThreadId(threads) : null)
      }, [threads, activeId])

      useEffect(() => {
        const payload = params !== null && typeof params === 'object' ? params : null
        if (!payload) return
        const requestId = typeof payload.requestId === 'string' && payload.requestId !== ''
          ? payload.requestId
          : 'rev:' + String(revision) + ':' + (typeof payload.quote === 'string' ? payload.quote.slice(0, 80) : '')
        if (processedRef.current.has(requestId)) return
        processedRef.current.add(requestId)
        if (typeof payload.threadId === 'string' && payload.threadId) {
          const existing = getThreads(sessionId).find(t => t.id === payload.threadId)
          if (existing) {
            setActiveId(existing.id)
            setHistoryOpen(false)
            composerFocusRef.current += 1
            setFocusTick(v => v + 1)
            return
          }
        }
        const quote = typeof payload.quote === 'string' ? payload.quote : ''
        if (quote.trim() === '') return
        const existing = getThreads(sessionId).find(t => t.requestId === requestId)
        if (existing) {
          setActiveId(existing.id)
          setHistoryOpen(false)
          composerFocusRef.current += 1
          setFocusTick(v => v + 1)
          return
        }
        const thread = createThread(sessionId, { quote, parentThreadId: typeof payload.parentThreadId === 'string' ? payload.parentThreadId : null, requestId })
        if (!thread) return
        setActiveId(thread.id)
        setHistoryOpen(false)
        composerFocusRef.current += 1
        setFocusTick(v => v + 1)
      }, [params, revision, sessionId])

      useEffect(() => {
        if (!composerFocusRef.current) return
        let tries = 0
        let frame = 0
        let timer = 0
        const focus = () => {
          const root = rootRef.current
          const el = root && typeof root.querySelector === 'function' ? root.querySelector('textarea') : null
          if (!el || typeof el.focus !== 'function') return false
          try { el.focus() } catch { return false }
          return true
        }
        const tick = () => {
          if (focus() || tries >= 20) return
          tries += 1
          timer = window.setTimeout(tick, 50)
        }
        frame = requestAnimationFrame(tick)
        return () => {
          cancelAnimationFrame(frame)
          if (timer) window.clearTimeout(timer)
        }
      }, [activeId, focusTick])

      function startDirect() {
        const list = getThreads(sessionId)
        const empty = list.find(t => !t.parentThreadId && !t.quote && t.messages.length === 0)
        const thread = empty || createThread(sessionId, { quote: '', direct: true })
        if (!thread) return
        setActiveId(thread.id)
        setHistoryOpen(false)
        composerFocusRef.current += 1
        setFocusTick(v => v + 1)
      }

      function handleDelete(threadId) {
        const removed = removeThread(sessionId, threadId)
        if (activeId && removed.has(activeId)) {
          const remaining = getThreads(sessionId)
          setActiveId(remaining.length ? pickLatestThreadId(remaining) : null)
        }
      }

      const rows = historyOpen ? buildThreadTree(threads) : []
      const historyRows = rows.map(row => h('div', { key: row.thread.id, style: { ...S.historyRow, paddingLeft: 2 + row.depth * 12 } },
        h('button', {
          type: 'button',
          title: row.thread.quote || TXT.direct,
          onClick: () => { setActiveId(row.thread.id); setHistoryOpen(false) },
          style: {
            flex: 1, minWidth: 0, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            border: '1px solid ' + (row.thread.id === activeId ? C.border2 : 'transparent'),
            background: row.thread.id === activeId ? C.layer2 : 'transparent', color: C.text,
            borderRadius: 6, padding: '4px 6px', cursor: 'pointer', font: 'inherit', fontSize: 12,
          },
        }, (row.depth > 0 ? '↳ ' : '') + threadLabel(row.thread)),
        h(Btn, { onClick: () => handleDelete(row.thread.id), title: TXT.deleteTip, style: { padding: '1px 6px', fontSize: 11 } }, '×'),
      ))

      return h('div', { ref: rootRef, style: S.root, 'data-dsh-followup': '', 'data-dsh-followup-session': String(sessionId || '') },
        h('div', { 'data-dsh-followup-zoom': 'sidebar', style: zoomSurfaceStyle(zoomPercent) },
          h('div', { style: S.header },
            h('div', { style: S.title }, TXT.tabTitle),
            h('div', { style: S.headerActions },
              h(Btn, { onClick: startDirect, title: TXT.directAsk }, TXT.directAsk),
              h(Btn, { onClick: () => setHistoryOpen(v => !v), title: TXT.history }, TXT.history + ' (' + String(threads.length) + ')'),
            ),
          ),
          historyOpen
            ? h('div', { style: S.history },
                historyRows.length > 0 ? historyRows : h('div', { style: S.hint }, TXT.emptyThreads))
            : null,
          !active
            ? h('div', { style: S.welcome },
                h('div', null, TXT.newHint),
                h('div', { style: { marginTop: 8 } }, h(Btn, { primary: true, onClick: startDirect }, TXT.directAsk)),
              )
            : h(ThreadView, {
                key: active.id,
                sessionId,
                thread: active,
                threads,
                catalog,
                onNavigate: (threadId) => { setActiveId(threadId); setHistoryOpen(false) },
              }),
        ),
      )
    }

    // Native dockkit floats that host our follow-up panel only offer the
    // dockkit bottom-right grip. Add our own invisible edge and corner grips to
    // those floats only (never to other plugins' floats and never to the
    // standalone floating windows drawn by this plugin). During a drag the
    // floating panel's own --dsh-dockkit-float-* variables are updated for a
    // live preview; the final rectangle is committed once on release through
    // the sidebar-right session store.
    function installNativeFloatResize(ctx) {
      if (typeof document === 'undefined' || typeof window === 'undefined') return () => {}
      const EDGE = 6
      const CORNER = 12
      // Native CSSStyleDeclaration does not add `px` to numeric lengths the way
      // React's style prop does: assigning `{ width: 6 }` drops the declaration
      // and leaves a zero-size grip. Keep every length as an explicit CSS value.
      const px = (value) => String(value) + 'px'
      const handles = [
        { mode: 'n', style: { top: px(0), left: px(12), right: px(12), height: px(EDGE), cursor: 'ns-resize' } },
        { mode: 's', style: { bottom: px(0), left: px(12), right: px(12), height: px(EDGE), cursor: 'ns-resize' } },
        { mode: 'e', style: { right: px(0), top: px(12), bottom: px(12), width: px(EDGE), cursor: 'ew-resize' } },
        { mode: 'w', style: { left: px(0), top: px(12), bottom: px(12), width: px(EDGE), cursor: 'ew-resize' } },
        { mode: 'nw', style: { left: px(0), top: px(0), width: px(CORNER), height: px(CORNER), cursor: 'nwse-resize' } },
        { mode: 'ne', style: { right: px(0), top: px(0), width: px(CORNER), height: px(CORNER), cursor: 'nesw-resize' } },
        { mode: 'sw', style: { left: px(0), bottom: px(0), width: px(CORNER), height: px(CORNER), cursor: 'nesw-resize' } },
        { mode: 'se', style: { right: px(0), bottom: px(0), width: px(CORNER), height: px(CORNER), cursor: 'nwse-resize' } },
      ]
      const live = new Set()
      let stopped = false
      let frame = 0

      const topBound = () => windowsTitlebarInset()

      const startResize = (event, mode, el) => {
        if (event.button !== 0 || typeof event.pointerId !== 'number') return
        const sessionNode = el.querySelector('[data-dsh-followup-session]')
        const paneId = el.getAttribute('data-dockkit-float')
        const sessionId = sessionNode ? sessionNode.getAttribute('data-dsh-followup-session') : null
        if (!paneId || !sessionId) return
        let actions = null
        try {
          const sidebar = ctx.get('sidebarRight')
          const adopted = sidebar && sidebar.adopted && typeof sidebar.adopted.get === 'function'
            ? sidebar.adopted.get(sessionId)
            : null
          actions = adopted && adopted.store ? adopted.store.actions : null
        } catch { actions = null }
        if (!actions || typeof actions.resizeFloat !== 'function') return

        event.preventDefault()
        event.stopPropagation()
        try {
          if (typeof actions.focusPane === 'function') actions.focusPane(sessionId, paneId)
        } catch { /* the resize still works without the focus bump */ }

        const start = el.getBoundingClientRect()
        const startX = event.clientX
        const startY = event.clientY
        const startPointer = event.pointerId
        let moved = false
        let latest = { x: start.left, y: start.top, w: start.width, h: start.height }

        const writeVars = (rect) => {
          try {
            el.style.setProperty('--dsh-dockkit-float-x', rect.x + 'px')
            el.style.setProperty('--dsh-dockkit-float-y', rect.y + 'px')
            el.style.setProperty('--dsh-dockkit-float-width', rect.w + 'px')
            el.style.setProperty('--dsh-dockkit-float-height', rect.h + 'px')
          } catch { /* ignore */ }
        }
        const restoreStart = () => writeVars({ x: start.left, y: start.top, w: start.width, h: start.height })

        const onMove = (ev) => {
          if (typeof ev.pointerId === 'number' && ev.pointerId !== startPointer) return
          const vw = window.innerWidth || 1280
          const vh = window.innerHeight || 800
          const dx = ev.clientX - startX
          const dy = ev.clientY - startY
          const rightEdge = start.left + start.width
          const bottomEdge = start.top + start.height
          let x = start.left
          let y = start.top
          let w = start.width
          let h = start.height
          if (mode.includes('e')) {
            const maxW = Math.max(1, vw - start.left)
            w = clampNumber(start.width + dx, Math.min(FLOAT_MIN_W, maxW), maxW)
          }
          if (mode.includes('s')) {
            const maxH = Math.max(1, vh - start.top)
            h = clampNumber(start.height + dy, Math.min(FLOAT_MIN_H, maxH), maxH)
          }
          if (mode.includes('w')) {
            x = clampNumber(start.left + dx, 0, Math.max(0, rightEdge - FLOAT_MIN_W))
            w = rightEdge - x
          }
          if (mode.includes('n')) {
            const bound = topBound()
            y = clampNumber(start.top + dy, bound, Math.max(bound, bottomEdge - FLOAT_MIN_H))
            h = bottomEdge - y
          }
          if (x === latest.x && y === latest.y && w === latest.w && h === latest.h) return
          latest = { x, y, w, h }
          moved = true
          writeVars(latest)
        }

        const stop = () => {
          document.removeEventListener('pointermove', onMove)
          document.removeEventListener('pointerup', finish)
          document.removeEventListener('pointercancel', finish)
          live.delete(stop)
        }

        const finish = (ev) => {
          if (ev && typeof ev.pointerId === 'number' && ev.pointerId !== startPointer) return
          stop()
          if (!moved) return
          try {
            actions.resizeFloat(sessionId, paneId, { x: latest.x, y: latest.y, width: latest.w, height: latest.h })
          } catch (error) {
            console.warn('[dsh-followup] the native floating window could not be resized:', error)
            restoreStart()
          }
        }

        live.add(stop)
        document.addEventListener('pointermove', onMove)
        document.addEventListener('pointerup', finish)
        document.addEventListener('pointercancel', finish)
      }

      const attach = (el) => {
        for (const handle of handles) {
          const grip = document.createElement('div')
          grip.setAttribute('data-dsh-followup-native-handle', handle.mode)
          grip.setAttribute('aria-hidden', 'true')
          Object.assign(grip.style, {
            position: 'absolute', zIndex: '40', touchAction: 'none', userSelect: 'none',
            ...handle.style,
          })
          grip.addEventListener('pointerdown', (event) => { startResize(event, handle.mode, el) })
          el.appendChild(grip)
        }
      }

      const sync = () => {
        if (stopped) return
        let floats = []
        try { floats = Array.from(document.querySelectorAll('[data-dockkit-float]')) } catch { return }
        for (const el of floats) {
          if (!(el instanceof HTMLElement)) continue
          // Skip if handles already attached
          if (el.querySelector('[data-dsh-followup-native-handle]') !== null) continue
          // Only attach to floats containing our plugin's session marker
          if (el.querySelector('[data-dsh-followup-session]') === null) continue
          attach(el)
        }
      }

      const schedule = () => {
        if (stopped || frame) return
        frame = window.requestAnimationFrame(() => {
          frame = 0
          if (!stopped) sync()
        })
      }

      let observer = null
      try {
        observer = new MutationObserver(schedule)
        observer.observe(document.body || document.documentElement, {
          childList: true, subtree: true, attributes: true, attributeFilter: ['data-dockkit-float'],
        })
      } catch { observer = null }
      
      // Fallback: periodic sync to catch late-mounting components inside native floats
      const intervalId = window.setInterval(() => {
        if (!stopped) sync()
      }, 500)
      
      sync()

      return () => {
        stopped = true
        if (observer) observer.disconnect()
        if (frame) {
          try { window.cancelAnimationFrame(frame) } catch { /* ignore */ }
          frame = 0
        }
        window.clearInterval(intervalId)
        for (const stop of Array.from(live)) stop()
        try {
          for (const grip of Array.from(document.querySelectorAll('[data-dsh-followup-native-handle]'))) grip.remove()
        } catch { /* ignore */ }
      }
    }

    // ── Plugin activation ───────────────────────────────────────────────────
    function apply(ctx) {
      console.info('[dsh-followup] client applied')
      ctx.inject(['slots'], (c) => {
        const slots = c.get('slots')
        if (!slots || typeof slots.register !== 'function') {
          console.warn('[dsh-followup] the slots service is unavailable; client plugin inactive')
          return
        }

        let services = null
        let settled = false

        const readMainModel = (sessionId) => {
          try {
            const sessionsSvc = c.get('sessions')
            if (!sessionsSvc || typeof sessionsSvc.scope !== 'function') return null
            const scoped = sessionsSvc.scope(sessionId)
            if (!scoped) return null
            const session = typeof sessionsSvc.sessionOf === 'function' ? sessionsSvc.sessionOf(scoped) : null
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
        setMainModelReader(readMainModel)

        // The active Session is kept by the ui-workspace navigation selection
        // store. Root-scope slot trees do not carry a sessionId, so the
        // floating-window overlay reads it lazily from that store and follows
        // its updates. The visible conversation marker is only a fallback for
        // hosts where the service is not available.
        const readCurrentSessionId = () => {
          try {
            const workspace = c.get('uiWorkspace')
            const selection = workspace && workspace.selection
            if (selection && typeof selection.getSnapshot === 'function') {
              const value = selection.getSnapshot()
              if (value && typeof value.sessionId === 'string' && value.sessionId !== '') return value.sessionId
            }
          } catch { /* fall through to the DOM fallback */ }
          try {
            const nodes = document.querySelectorAll('[data-conversation-session]')
            for (const node of nodes) {
              const id = node.getAttribute('data-conversation-session')
              if (!id) continue
              const rect = node.getBoundingClientRect()
              if (rect.width > 0 && rect.height > 0) return id
            }
          } catch { /* ignore */ }
          return null
        }

        const subscribeCurrentSessionId = (listener) => {
          let stopped = false
          let boundStore = null
          let offStore = null
          let offService = null
          const bind = () => {
            if (stopped) return
            let store = null
            try {
              const workspace = c.get('uiWorkspace')
              const selection = workspace && workspace.selection
              if (selection && typeof selection.subscribe === 'function') store = selection
            } catch { store = null }
            if (store === boundStore) return
            if (offStore) {
              try { offStore() } catch { /* ignore */ }
            }
            boundStore = store
            offStore = null
            if (store) {
              try { offStore = store.subscribe(listener) } catch { offStore = null }
            }
            // The workspace service can arrive after this overlay mounts;
            // notify once when its selection store becomes available.
            try { listener() } catch { /* ignore */ }
          }
          try { offService = c.on('internal/service', bind) } catch { offService = null }
          bind()
          return () => {
            stopped = true
            if (offStore) {
              try { offStore() } catch { /* ignore */ }
            }
            if (typeof offService === 'function') {
              try { offService() } catch { /* ignore */ }
            }
          }
        }

        const floatSession = { read: readCurrentSessionId, subscribe: subscribeCurrentSessionId }

        // Open (or reveal) the panel in the session that owns the selection and
        // verify that it is actually on screen: the sidebar service can still be
        // mounting, the Session's store can be adopted a tick later, or the
        // column can be collapsed. Always send the request through openTabIn so
        // an already-open page receives the new params. A floating window is
        // never opened from here: floating is reserved for the user's own
        // drag-out or the explicit floating-window action.
        function openPanelFor(sessionId, params) {
          const requestId = params.requestId
          let attempts = 0
          const maxAttempts = 24
          const panelShown = () => {
            try {
              const nodes = document.querySelectorAll('[data-dsh-followup-session]')
              for (const node of nodes) {
                if (node.getAttribute('data-dsh-followup-session') !== String(sessionId)) continue
                const rect = node.getBoundingClientRect()
                if (rect.width < 20 || rect.height < 20) continue
                if (rect.right <= 0 || rect.bottom <= 0) continue
                if (rect.left >= (window.innerWidth || 0) || rect.top >= (window.innerHeight || 0)) continue
                return true
              }
            } catch { /* fall through */ }
            return false
          }
          const isVisible = (found) => {
            const sidebar = found.sidebar
            let mounted = undefined
            try {
              mounted = sidebar.mounted && typeof sidebar.mounted.getSnapshot === 'function'
                ? sidebar.mounted.getSnapshot()
                : undefined
            } catch { mounted = undefined }
            if (mounted !== sessionId) return false
            let tab = null
            try {
              const tabs = typeof sidebar.tabsIn === 'function' ? sidebar.tabsIn(sessionId) : []
              tab = tabs.find(t => t.kind === TAB_KIND) || null
            } catch { tab = null }
            if (!tab) return false
            let expanded = true
            try {
              expanded = typeof sidebar.isExpanded === 'function' ? sidebar.isExpanded() : true
            } catch { expanded = true }
            if (!expanded) {
              try {
                if (typeof sidebar.toggleExpanded === 'function') sidebar.toggleExpanded()
              } catch { /* retry on the next attempt */ }
              return false
            }
            try {
              const active = typeof sidebar.active === 'function' ? sidebar.active() : undefined
              if (!active || active.kind !== TAB_KIND) {
                if (typeof sidebar.focus === 'function') sidebar.focus(tab.id)
                return false
              }
            } catch { return false }
            if (!panelShown()) return false
            return getThreads(sessionId).some(t => t.requestId === requestId)
          }
          const attempt = () => {
            installSidebar()
            const found = services
            if (found) {
              try {
                const sidebar = found.sidebar
                const threadReady = getThreads(sessionId).some(t => t.requestId === requestId)
                if (!threadReady) {
                  const mounted = sidebar.mounted && typeof sidebar.mounted.getSnapshot === 'function'
                    ? sidebar.mounted.getSnapshot()
                    : undefined
                  if (typeof sidebar.openTabIn === 'function') sidebar.openTabIn(sessionId, TAB_KIND, { params })
                  else if (mounted === sessionId && typeof sidebar.openTab === 'function') sidebar.openTab(TAB_KIND, { params })
                }
              } catch (error) {
                console.warn('[dsh-followup] opening the follow-up panel failed:', error)
              }
            }
            attempts += 1
            if (found && isVisible(found)) return
            if (attempts < maxAttempts) {
              window.setTimeout(attempt, 70)
              return
            }
            console.warn('[dsh-followup] the right sidebar did not reveal the follow-up panel; the request is saved and will be shown when the panel is opened')
          }
          attempt()
        }

        const opener = {
          open(sessionId, rawText) {
            if (typeof rawText !== 'string' || rawText.trim() === '') return
            const params = { requestId: uid(), quote: clipText(rawText, MAX_QUOTE_CHARS) }
            openPanelFor(sessionId, params)
          },
          openFloat(sessionId, rawText) {
            if (typeof rawText !== 'string' || rawText.trim() === '') return null
            const quote = clipText(rawText, MAX_QUOTE_CHARS)
            const thread = createThread(sessionId, { quote })
            if (!thread) return null
            const win = openFloat(sessionId, thread.id)
            focusThreadComposer(thread.id)
            return win
          },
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
            }))
        }

        function TabTitle() {
          return h('span', {
            style: { whiteSpace: 'nowrap' },
            title: TXT.dragHint,
            'data-dsh-followup-tab-title': '',
          }, TXT.tabTitle)
        }

        c.effect(() => installTabDragFeedback(), 'dsh-followup: sidebar tab drag feedback')

        c.effect(() => installStorageSync(), 'dsh-followup: cross-tab storage sync')

        c.effect(() => installFloatFocus(), 'dsh-followup: floating window focus')

        c.effect(() => installNativeFloatResize(c), 'dsh-followup: native floating window resize')

        // Main-chat entry: a 「追问」 pill beside the native 「引用文本」 pill on
        // left selection. It never registers a text interaction, so the built-in
        // quote flow and the native right-click menu remain untouched.
        c.effect(() => slots.inject('shell.overlay', () => slots.register({
          name: 'shell.overlay',
          id: SELECTION_OVERLAY_ID,
        }, (props) => h(ChatSelectionBar, { ...props, opener, sessionApi: floatSession }))), 'dsh-followup: chat selection entry')

        // Floating follow-up windows live on the frame-wide overlay layer.
        c.effect(() => slots.inject('shell.overlay', () => slots.register({
          name: 'shell.overlay',
          id: FLOAT_OVERLAY_ID,
        }, (props) => h(FloatsOverlay, { ...props, sessionApi: floatSession }))), 'dsh-followup: floating window overlay')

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
