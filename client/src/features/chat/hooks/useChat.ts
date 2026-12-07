import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import { useAuth } from '../../auth/hooks/useAuth'
import {
  type ChatRole,
  type Message,
  DEFAULT_CHANNELS,
  INITIAL_CHAT_STATE,
  buildChannelKey,
  chatReducer,
  deduplicateMessages,
  fetchChannelMessages,
  getBrowserStorage,
  normalizeChannelId,
  normalizeLanguageCode,
  postChannelMessage,
  withMessageOwnership,
  writeStoredChannelMessages,
} from '../state/chatStore'

export type { Channel, ChatRole, Message } from '../state/chatStore'

export type UseChatOptions = {
  role?: ChatRole
  enabled?: boolean
}

const EMPTY_MESSAGES: Message[] = []

function createMessageId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function submitAndReconcileMessage(options: {
  languageCode: string
  channelId: string
  optimistic: Message
  token?: string | null
  isStillActive: () => boolean
  onReconcile: (optimisticId: string, posted: Message) => void
}): Promise<void> {
  const { languageCode, channelId, optimistic, token, isStillActive, onReconcile } = options
  const posted = await postChannelMessage({
    languageCode,
    channelId,
    text: optimistic.text,
    role: optimistic.role,
    token,
  })
  if (!posted || !isStillActive()) {
    return
  }
  onReconcile(optimistic.id, posted)
}

export function useChat(
  languageCode: string,
  channelId: string,
  options?: UseChatOptions
) {
  const { user, token } = useAuth()
  const activeRole: ChatRole = options?.role ?? 'learner'
  const enabled = options?.enabled ?? true

  const normalizedLang = normalizeLanguageCode(languageCode)
  const normalizedChannel = normalizeChannelId(channelId)
  const channelKey = buildChannelKey(normalizedLang, normalizedChannel)

  const [state, dispatch] = useReducer(chatReducer, INITIAL_CHAT_STATE)
  const channels = DEFAULT_CHANNELS
  const onlineCount = 512

  // Synchronous render-time isolation: never expose messages from a previous channel
  // during the render frame before the lifecycle effect resets state.
  const isChannelSynced = state.activeChannelKey === channelKey
  const rawMessages = isChannelSynced
    ? (state.messagesByChannel[channelKey] ?? EMPTY_MESSAGES)
    : EMPTY_MESSAGES

  const activeMessagesRef = useRef<Message[]>(EMPTY_MESSAGES)
  useEffect(() => {
    activeMessagesRef.current = rawMessages
  }, [rawMessages])

  const requestEpochRef = useRef(0)
  const apiSupportedRef = useRef(false)
  const pendingOptimisticRef = useRef<Message[]>([])
  const isLoadingRef = useRef(Boolean(enabled))

  useEffect(() => {
    requestEpochRef.current += 1
    const epoch = requestEpochRef.current
    const targetKey = channelKey
    const targetLang = normalizedLang
    const targetChannel = normalizedChannel

    apiSupportedRef.current = false
    pendingOptimisticRef.current = []
    activeMessagesRef.current = EMPTY_MESSAGES
    isLoadingRef.current = Boolean(enabled)
    dispatch({ type: 'RESET_STATE' })

    if (!enabled) {
      return () => {
        requestEpochRef.current += 1
        pendingOptimisticRef.current = []
        activeMessagesRef.current = EMPTY_MESSAGES
        apiSupportedRef.current = false
        isLoadingRef.current = false
        dispatch({ type: 'RESET_STATE' })
      }
    }

    const controller = new AbortController()
    let isCurrent = true

    dispatch({ type: 'LOAD_START', channelKey: targetKey })

    async function loadMessages() {
      try {
        const result = await fetchChannelMessages({
          languageCode: targetLang,
          channelId: targetChannel,
          token,
          signal: controller.signal,
        })

        if (
          !isCurrent ||
          controller.signal.aborted ||
          requestEpochRef.current !== epoch
        ) {
          return
        }

        if (result.source === 'api' || result.source === 'local') {
          apiSupportedRef.current = result.source === 'api'
          const pending = pendingOptimisticRef.current
          const mergedMessages = deduplicateMessages([...result.messages, ...pending])
          pendingOptimisticRef.current = []
          isLoadingRef.current = false

          if (result.source === 'local' && pending.length > 0) {
            writeStoredChannelMessages(getBrowserStorage(), targetKey, mergedMessages)
          }

          dispatch({
            type: 'LOAD_SUCCESS',
            channelKey: targetKey,
            messages: mergedMessages,
          })

          if (result.source === 'api' && pending.length > 0) {
            for (const optimistic of pending) {
              void submitAndReconcileMessage({
                languageCode: targetLang,
                channelId: targetChannel,
                optimistic,
                token,
                isStillActive: () =>
                  isCurrent &&
                  !controller.signal.aborted &&
                  requestEpochRef.current === epoch,
                onReconcile: (optimisticId, posted) => {
                  dispatch({
                    type: 'RECONCILE_MESSAGE',
                    channelKey: targetKey,
                    optimisticId,
                    message: posted,
                  })
                },
              })
            }
          }
          return
        }

        pendingOptimisticRef.current = []
        isLoadingRef.current = false
        dispatch({
          type: 'LOAD_ERROR',
          channelKey: targetKey,
          error: result.error,
        })
      } catch (err) {
        if (
          !isCurrent ||
          controller.signal.aborted ||
          requestEpochRef.current !== epoch
        ) {
          return
        }
        if (err instanceof DOMException && err.name === 'AbortError') {
          return
        }
        pendingOptimisticRef.current = []
        isLoadingRef.current = false
        dispatch({
          type: 'LOAD_ERROR',
          channelKey: targetKey,
          error: 'Unable to load channel messages.',
        })
      }
    }

    void loadMessages()

    return () => {
      isCurrent = false
      requestEpochRef.current += 1
      controller.abort()
      pendingOptimisticRef.current = []
      activeMessagesRef.current = EMPTY_MESSAGES
      apiSupportedRef.current = false
      isLoadingRef.current = false
      dispatch({ type: 'RESET_STATE' })
    }
  }, [channelKey, enabled, normalizedChannel, normalizedLang, token])

  const isLoadingChannel = !enabled
    ? false
    : isChannelSynced
      ? (state.loadingByChannel[channelKey] ?? true)
      : true

  useEffect(() => {
    isLoadingRef.current = isLoadingChannel
  }, [isLoadingChannel])

  const sendMessage = useCallback(
    (text: string) => {
      if (!enabled) {
        return
      }
      const trimmed = text.trim()
      if (!trimmed) {
        return
      }

      const targetKey = channelKey
      const targetLang = normalizedLang
      const targetChannel = normalizedChannel
      const sendEpoch = requestEpochRef.current
      const username = user?.username?.trim() || 'you'

      const newMsg: Message = {
        id: createMessageId(),
        username,
        role: activeRole,
        text: trimmed,
        timestamp: new Date().toLocaleTimeString([], {
          hour: 'numeric',
          minute: '2-digit',
        }),
        isOwn: true,
      }

      if (isLoadingRef.current) {
        pendingOptimisticRef.current = deduplicateMessages([
          ...pendingOptimisticRef.current,
          newMsg,
        ])
      }

      const nextMessages = deduplicateMessages([...activeMessagesRef.current, newMsg])
      activeMessagesRef.current = nextMessages

      dispatch({
        type: 'APPEND_MESSAGE',
        channelKey: targetKey,
        message: newMsg,
      })

      if (apiSupportedRef.current) {
        void submitAndReconcileMessage({
          languageCode: targetLang,
          channelId: targetChannel,
          optimistic: newMsg,
          token,
          isStillActive: () => requestEpochRef.current === sendEpoch,
          onReconcile: (optimisticId, posted) => {
            if (pendingOptimisticRef.current.some((msg) => msg.id === optimisticId)) {
              pendingOptimisticRef.current = deduplicateMessages(
                pendingOptimisticRef.current.map((msg) =>
                  msg.id === optimisticId ? posted : msg
                )
              )
            }
            dispatch({
              type: 'RECONCILE_MESSAGE',
              channelKey: targetKey,
              optimisticId,
              message: posted,
            })
          },
        })
      } else if (!isLoadingRef.current) {
        writeStoredChannelMessages(getBrowserStorage(), targetKey, nextMessages)
      }
    },
    [activeRole, channelKey, enabled, normalizedChannel, normalizedLang, token, user?.username]
  )

  const messages = useMemo(
    () => withMessageOwnership(rawMessages, user?.username),
    [rawMessages, user?.username]
  )

  const loading = isLoadingChannel
  const error = isChannelSynced ? (state.errorByChannel[channelKey] ?? '') : ''

  return {
    messages,
    channels,
    loading,
    error,
    onlineCount,
    sendMessage,
  }
}
