export type ChatRole = 'helper' | 'learner'

export type Message = {
  id: string
  username: string
  role: ChatRole
  text: string
  timestamp: string
  isOwn?: boolean
}

export type Channel = {
  id: string
  name: string
  icon: string
  description?: string
}

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export const DEFAULT_CHANNEL_ID = 'general'

export const DEFAULT_CHANNELS: Channel[] = [
  { id: 'general', name: 'general', icon: '💬', description: 'General discussion for all topics' },
  { id: 'introductions', name: 'introductions', icon: '👋', description: 'Introduce yourself to the community' },
  { id: 'grammar-help', name: 'grammar-help', icon: '📘', description: 'Grammar questions and explanations' },
  { id: 'vocabulary', name: 'vocabulary', icon: '📝', description: 'Word of the day, vocab tips and tricks' },
  { id: 'culture', name: 'culture', icon: '🎭', description: 'Cultural insights and traditions' },
  { id: 'pronunciation', name: 'pronunciation', icon: '🎙️', description: 'Pronunciation practice and tips' },
  { id: 'resources', name: 'resources', icon: '📚', description: 'Useful learning resources and tools' },
]

export const CHAT_STORAGE_KEY_PREFIX = 'dialectlab_chat_v1:'

export type ChatState = {
  activeChannelKey: string | null
  messagesByChannel: Record<string, Message[]>
  loadingByChannel: Record<string, boolean>
  errorByChannel: Record<string, string>
}

export type ChatAction =
  | { type: 'RESET_STATE' }
  | { type: 'RESET_CHANNEL'; channelKey: string }
  | { type: 'LOAD_START'; channelKey: string }
  | { type: 'LOAD_SUCCESS'; channelKey: string; messages: Message[] }
  | { type: 'LOAD_ERROR'; channelKey: string; error: string }
  | { type: 'APPEND_MESSAGE'; channelKey: string; message: Message }
  | { type: 'RECONCILE_MESSAGE'; channelKey: string; optimisticId: string; message: Message }

export const INITIAL_CHAT_STATE: ChatState = {
  activeChannelKey: null,
  messagesByChannel: {},
  loadingByChannel: {},
  errorByChannel: {},
}

export function normalizeLanguageCode(languageCode: string): string {
  return languageCode.trim().toLowerCase()
}

export function normalizeChannelId(channelId: string): string {
  return channelId.trim().toLowerCase()
}

export function buildChannelKey(languageCode: string, channelId: string): string {
  const lang = encodeURIComponent(normalizeLanguageCode(languageCode))
  const channel = encodeURIComponent(normalizeChannelId(channelId))
  return `${lang}:${channel}`
}

export function resolveChannel(
  channels: readonly Channel[],
  channelId?: string
): Channel | undefined {
  if (!channelId) return undefined
  const normalized = normalizeChannelId(channelId)
  return channels.find((ch) => ch.id === normalized)
}

function omitRecordKey<T>(
  record: Record<string, T>,
  key: string
): Record<string, T> {
  if (!Object.hasOwn(record, key)) {
    return record
  }
  const next = { ...record }
  delete next[key]
  return next
}

/**
 * Deduplicates messages by trimmed non-empty ID while preserving chronological order.
 */
export function deduplicateMessages(messages: readonly Message[]): Message[] {
  const indexById = new Map<string, number>()
  const unique: Message[] = []

  for (const msg of messages) {
    const normalizedId = msg.id.trim()
    if (!normalizedId) {
      continue
    }
    const existingIndex = indexById.get(normalizedId)
    if (existingIndex === undefined) {
      indexById.set(normalizedId, unique.length)
      unique.push(msg)
    } else {
      unique[existingIndex] = msg
    }
  }

  return unique
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'RESET_STATE':
      return INITIAL_CHAT_STATE

    case 'RESET_CHANNEL':
      return {
        ...state,
        activeChannelKey:
          state.activeChannelKey === action.channelKey ? null : state.activeChannelKey,
        messagesByChannel: omitRecordKey(state.messagesByChannel, action.channelKey),
        loadingByChannel: omitRecordKey(state.loadingByChannel, action.channelKey),
        errorByChannel: omitRecordKey(state.errorByChannel, action.channelKey),
      }

    case 'LOAD_START':
      return {
        ...state,
        activeChannelKey: action.channelKey,
        // Clear any stale messages for the target channel before fetching fresh data.
        messagesByChannel: omitRecordKey(state.messagesByChannel, action.channelKey),
        loadingByChannel: {
          ...state.loadingByChannel,
          [action.channelKey]: true,
        },
        errorByChannel: {
          ...state.errorByChannel,
          [action.channelKey]: '',
        },
      }

    case 'LOAD_SUCCESS':
      return {
        ...state,
        activeChannelKey: action.channelKey,
        messagesByChannel: {
          ...state.messagesByChannel,
          [action.channelKey]: deduplicateMessages(action.messages),
        },
        loadingByChannel: {
          ...state.loadingByChannel,
          [action.channelKey]: false,
        },
        errorByChannel: {
          ...state.errorByChannel,
          [action.channelKey]: '',
        },
      }

    case 'LOAD_ERROR':
      return {
        ...state,
        activeChannelKey: action.channelKey,
        loadingByChannel: {
          ...state.loadingByChannel,
          [action.channelKey]: false,
        },
        errorByChannel: {
          ...state.errorByChannel,
          [action.channelKey]: action.error,
        },
      }

    case 'APPEND_MESSAGE': {
      const existing = state.messagesByChannel[action.channelKey] ?? []
      if (existing.some((msg) => msg.id === action.message.id)) {
        return state
      }
      return {
        ...state,
        messagesByChannel: {
          ...state.messagesByChannel,
          [action.channelKey]: [...existing, action.message],
        },
      }
    }

    case 'RECONCILE_MESSAGE': {
      const existing = state.messagesByChannel[action.channelKey] ?? []
      const hasOptimistic = existing.some((msg) => msg.id === action.optimisticId)
      const nextMessages = hasOptimistic
        ? deduplicateMessages(
            existing.map((msg) => (msg.id === action.optimisticId ? action.message : msg))
          )
        : deduplicateMessages([...existing, action.message])
      return {
        ...state,
        messagesByChannel: {
          ...state.messagesByChannel,
          [action.channelKey]: nextMessages,
        },
      }
    }
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeRole(value: unknown): ChatRole | null {
  if (value === 'helper' || value === 'teacher') {
    return 'helper'
  }
  if (value === 'learner') {
    return 'learner'
  }
  return null
}

export function parseMessage(value: unknown): Message | null {
  if (!isPlainRecord(value)) {
    return null
  }

  const rawId =
    typeof value.id === 'string'
      ? value.id.trim()
      : typeof value.id === 'number' && Number.isFinite(value.id)
        ? String(value.id)
        : ''

  const username = typeof value.username === 'string' ? value.username.trim() : ''
  const role = normalizeRole(value.role)
  const text = typeof value.text === 'string' ? value.text : null
  const timestamp = typeof value.timestamp === 'string' ? value.timestamp : ''

  if (!rawId || !username || !role || text === null) {
    return null
  }

  return {
    id: rawId,
    username,
    role,
    text,
    timestamp,
    ...(typeof value.isOwn === 'boolean' ? { isOwn: value.isOwn } : {}),
  }
}

export function parseMessageList(value: unknown): Message[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const parsed: Message[] = []
  for (const item of value) {
    const msg = parseMessage(item)
    if (msg) {
      parsed.push(msg)
    }
  }
  return deduplicateMessages(parsed)
}

export function withMessageOwnership(
  messages: readonly Message[],
  currentUsername?: string | null
): Message[] {
  const normalizedCurrent = currentUsername?.trim().toLowerCase()
  return messages.map((msg) => ({
    ...msg,
    isOwn: normalizedCurrent
      ? msg.username.trim().toLowerCase() === normalizedCurrent
      : Boolean(msg.isOwn),
  }))
}

export function getBrowserStorage(): StorageLike | null {
  try {
    return typeof globalThis.localStorage !== 'undefined'
      ? globalThis.localStorage
      : null
  } catch {
    return null
  }
}

export function getChannelStorageKey(channelKey: string): string {
  return `${CHAT_STORAGE_KEY_PREFIX}${channelKey}`
}

export function readStoredChannelMessages(
  storage: StorageLike | null,
  channelKey: string
): Message[] {
  if (!storage) return []
  try {
    const raw = storage.getItem(getChannelStorageKey(channelKey))
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return parseMessageList(parsed) ?? []
  } catch {
    return []
  }
}

export function writeStoredChannelMessages(
  storage: StorageLike | null,
  channelKey: string,
  messages: readonly Message[]
): void {
  if (!storage) return
  try {
    storage.setItem(
      getChannelStorageKey(channelKey),
      JSON.stringify(deduplicateMessages(messages))
    )
  } catch {
    // Ignore storage write failures in restricted environments.
  }
}

export function buildMessagesUrl(languageCode: string, channelId: string): string {
  const lang = encodeURIComponent(normalizeLanguageCode(languageCode))
  const channel = encodeURIComponent(normalizeChannelId(channelId))
  return `/api/chat/${lang}/${channel}/messages`
}

export type FetchMessagesResult =
  | { source: 'api'; messages: Message[] }
  | { source: 'local'; messages: Message[] }
  | { source: 'error'; error: string }

async function tryParseJson(res: Response): Promise<unknown> {
  try {
    return await res.json()
  } catch {
    return null
  }
}

export async function fetchChannelMessages(options: {
  languageCode: string
  channelId: string
  token?: string | null
  signal?: AbortSignal
  storage?: StorageLike | null
}): Promise<FetchMessagesResult> {
  const { languageCode, channelId, token, signal, storage = getBrowserStorage() } = options
  const channelKey = buildChannelKey(languageCode, channelId)
  const headers: Record<string, string> = {}
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  try {
    const res = await fetch(buildMessagesUrl(languageCode, channelId), {
      method: 'GET',
      headers,
      signal,
    })

    if (res.ok) {
      const json = await tryParseJson(res)
      const parsed = parseMessageList(json)
      if (parsed !== null) {
        return { source: 'api', messages: parsed }
      }
      // Non-JSON or unexpected payload (e.g., static fallback HTML) -> isolated local store.
      return {
        source: 'local',
        messages: readStoredChannelMessages(storage, channelKey),
      }
    }

    if (res.status === 401 || res.status === 403) {
      const errBody = await tryParseJson(res)
      const message =
        isPlainRecord(errBody) && typeof errBody.error === 'string' && errBody.error.trim()
          ? errBody.error
          : 'Unable to access channel messages.'
      return { source: 'error', error: message }
    }

    // 404 / 501 / dev proxy error when chat endpoints are not mounted yet -> isolated local store.
    return {
      source: 'local',
      messages: readStoredChannelMessages(storage, channelKey),
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err
    }
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError')
    }
    return {
      source: 'local',
      messages: readStoredChannelMessages(storage, channelKey),
    }
  }
}

export async function postChannelMessage(options: {
  languageCode: string
  channelId: string
  text: string
  role: ChatRole
  token?: string | null
}): Promise<Message | null> {
  const { languageCode, channelId, text, role, token } = options
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  try {
    const res = await fetch(buildMessagesUrl(languageCode, channelId), {
      method: 'POST',
      headers,
      body: JSON.stringify({ text, role }),
    })
    if (!res.ok) {
      return null
    }
    const json = await tryParseJson(res)
    if (isPlainRecord(json) && 'message' in json) {
      return parseMessage(json.message)
    }
    return parseMessage(json)
  } catch {
    return null
  }
}
