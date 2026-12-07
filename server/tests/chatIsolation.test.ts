import { afterEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_CHANNELS,
  INITIAL_CHAT_STATE,
  type Message,
  type StorageLike,
  buildChannelKey,
  chatReducer,
  deduplicateMessages,
  fetchChannelMessages,
  postChannelMessage,
  readStoredChannelMessages,
  resolveChannel,
  withMessageOwnership,
  writeStoredChannelMessages,
} from '../../client/src/features/chat/state/chatStore'

const originalFetch = globalThis.fetch

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>()
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value)
    },
    removeItem: (key) => {
      store.delete(key)
    },
  }
}

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('Chat channel keying and state isolation', () => {
  it('normalizes language and channel IDs into distinct canonical channel keys', () => {
    assert.equal(buildChannelKey('ES', 'General'), 'es:general')
    assert.equal(buildChannelKey(' es ', ' vocabulary '), 'es:vocabulary')
    assert.notEqual(
      buildChannelKey('es', 'general'),
      buildChannelKey('jp', 'general')
    )
    assert.notEqual(
      buildChannelKey('es', 'general'),
      buildChannelKey('es', 'vocabulary')
    )
    assert.equal(resolveChannel(DEFAULT_CHANNELS, 'GRAMMAR-HELP')?.id, 'grammar-help')
    assert.equal(resolveChannel(DEFAULT_CHANNELS, 'nonexistent'), undefined)
  })

  it('contains no hardcoded Japanese placeholder text in default channel metadata', () => {
    const serialized = JSON.stringify(DEFAULT_CHANNELS)
    assert.equal(serialized.includes('木漏れ日'), false)
    assert.equal(serialized.includes('komorebi'), false)
    assert.equal(serialized.includes('tomoko_helper'), false)
  })

  it('isolates messages per channelKey inside chatReducer', () => {
    const esKey = buildChannelKey('es', 'general')
    const esVocabKey = buildChannelKey('es', 'vocabulary')
    const jpKey = buildChannelKey('jp', 'vocabulary')

    const esMsg: Message = {
      id: 'm1',
      username: 'maria',
      role: 'helper',
      text: '¡Hola a todos!',
      timestamp: '9:00 AM',
    }
    const jpMsg: Message = {
      id: 'm2',
      username: 'kenji',
      role: 'learner',
      text: 'こんにちは',
      timestamp: '9:05 AM',
    }

    let state = chatReducer(INITIAL_CHAT_STATE, { type: 'LOAD_START', channelKey: esKey })
    state = chatReducer(state, { type: 'LOAD_SUCCESS', channelKey: esKey, messages: [esMsg] })
    state = chatReducer(state, { type: 'LOAD_SUCCESS', channelKey: jpKey, messages: [jpMsg] })

    assert.deepEqual(state.messagesByChannel[esKey], [esMsg])
    assert.deepEqual(state.messagesByChannel[jpKey], [jpMsg])
    assert.equal(state.messagesByChannel[esVocabKey], undefined)

    // Duplicate IDs in the same channel are ignored; appending to esKey never leaks to jpKey.
    state = chatReducer(state, { type: 'APPEND_MESSAGE', channelKey: esKey, message: esMsg })
    assert.equal(state.messagesByChannel[esKey]?.length, 1)
    assert.deepEqual(state.messagesByChannel[jpKey], [jpMsg])
  })

  it('returns empty messages (never Japanese placeholder) on 404 or network failure and isolates local storage', async () => {
    const storage = createMemoryStorage()
    const esGeneralKey = buildChannelKey('es', 'general')
    const esVocabKey = buildChannelKey('es', 'vocabulary')
    const jpVocabKey = buildChannelKey('jp', 'vocabulary')

    const spanishMessage: Message = {
      id: 'es-1',
      username: 'carlos',
      role: 'learner',
      text: 'Buenos días',
      timestamp: '10:00 AM',
    }
    writeStoredChannelMessages(storage, esGeneralKey, [spanishMessage])

    globalThis.fetch = async () =>
      new Response('Not Found', {
        status: 404,
      })

    const esGeneralResult = await fetchChannelMessages({
      languageCode: 'es',
      channelId: 'general',
      storage,
    })
    assert.equal(esGeneralResult.source, 'local')
    assert.deepEqual(esGeneralResult.messages, [spanishMessage])

    // Untouched channels in the same language or Japanese must remain empty.
    const esVocabResult = await fetchChannelMessages({
      languageCode: 'es',
      channelId: 'vocabulary',
      storage,
    })
    assert.equal(esVocabResult.source, 'local')
    assert.deepEqual(esVocabResult.messages, [])

    const jpVocabResult = await fetchChannelMessages({
      languageCode: 'jp',
      channelId: 'vocabulary',
      storage,
    })
    assert.equal(jpVocabResult.source, 'local')
    assert.deepEqual(jpVocabResult.messages, [])
    assert.deepEqual(readStoredChannelMessages(storage, jpVocabKey), [])
    assert.deepEqual(readStoredChannelMessages(storage, esVocabKey), [])
  })

  it('uses backend API messages when available and surfaces 401/403 auth errors', async () => {
    const storage = createMemoryStorage()
    let seenAuthHeader: string | null = null

    globalThis.fetch = async (url, init) => {
      assert.equal(url, '/api/chat/fr/culture/messages')
      const headers = new Headers(init?.headers)
      seenAuthHeader = headers.get('Authorization')
      return new Response(
        JSON.stringify([
          {
            id: 42,
            username: 'claire',
            role: 'teacher',
            text: 'Bienvenue à tous!',
            timestamp: '11:15 AM',
          },
          { invalid: true },
        ]),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      )
    }

    const okResult = await fetchChannelMessages({
      languageCode: 'FR',
      channelId: 'culture',
      token: 'jwt-123',
      storage,
    })

    assert.equal(seenAuthHeader, 'Bearer jwt-123')
    assert.equal(okResult.source, 'api')
    if (okResult.source === 'api') {
      assert.deepEqual(okResult.messages, [
        {
          id: '42',
          username: 'claire',
          role: 'helper',
          text: 'Bienvenue à tous!',
          timestamp: '11:15 AM',
        },
      ])
    }

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: 'Access denied' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })

    const errResult = await fetchChannelMessages({
      languageCode: 'fr',
      channelId: 'culture',
      token: 'bad-token',
      storage,
    })
    assert.deepEqual(errResult, { source: 'error', error: 'Access denied' })
  })

  it('falls back safely when fetch returns non-JSON 200 HTML or rejects', async () => {
    const storage = createMemoryStorage()

    globalThis.fetch = async () =>
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })

    const htmlResult = await fetchChannelMessages({
      languageCode: 'de',
      channelId: 'general',
      storage,
    })
    assert.deepEqual(htmlResult, { source: 'local', messages: [] })

    globalThis.fetch = async () => {
      throw new Error('Network offline')
    }

    const netResult = await fetchChannelMessages({
      languageCode: 'de',
      channelId: 'general',
      storage,
    })
    assert.deepEqual(netResult, { source: 'local', messages: [] })
  })

  it('propagates AbortError for cancelled channel requests', async () => {
    const controller = new AbortController()
    controller.abort()

    globalThis.fetch = async (_url, init) => {
      if (init?.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError')
      }
      return new Response('[]', { status: 200 })
    }

    await assert.rejects(
      () =>
        fetchChannelMessages({
          languageCode: 'kr',
          channelId: 'general',
          signal: controller.signal,
          storage: createMemoryStorage(),
        }),
      (err: unknown) => err instanceof DOMException && err.name === 'AbortError'
    )
  })

  it('posts channel message to scoped endpoint and computes ownership dynamically', async () => {
    globalThis.fetch = async (url, init) => {
      assert.equal(url, '/api/chat/sa/pronunciation/messages')
      assert.equal(init?.method, 'POST')
      assert.deepEqual(JSON.parse(String(init?.body)), {
        text: 'مرحبا',
        role: 'learner',
      })
      return new Response(
        JSON.stringify({
          message: {
            id: 'srv-1',
            username: 'alice',
            role: 'learner',
            text: 'مرحبا',
            timestamp: '12:00 PM',
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    }

    const posted = await postChannelMessage({
      languageCode: 'SA',
      channelId: 'pronunciation',
      text: 'مرحبا',
      role: 'learner',
      token: 'jwt-123',
    })
    assert.equal(posted?.id, 'srv-1')

    const owned = withMessageOwnership(
      [
        {
          id: '1',
          username: 'Alice',
          role: 'learner',
          text: 'Hi',
          timestamp: '12:00 PM',
        },
        {
          id: '2',
          username: 'bob',
          role: 'helper',
          text: 'Welcome!',
          timestamp: '12:01 PM',
        },
      ],
      'alice'
    )
    assert.equal(owned[0].isOwn, true)
    assert.equal(owned[1].isOwn, false)
  })

  it('clears channel messages on LOAD_START, RESET_CHANNEL, and RESET_STATE', () => {
    const generalKey = buildChannelKey('es', 'general')
    const vocabKey = buildChannelKey('es', 'vocabulary')
    const msg: Message = {
      id: 'g-1',
      username: 'elena',
      role: 'learner',
      text: 'Hola from general',
      timestamp: '5:50 AM',
    }

    let state = chatReducer(INITIAL_CHAT_STATE, { type: 'LOAD_START', channelKey: generalKey })
    assert.equal(state.activeChannelKey, generalKey)
    assert.equal(state.loadingByChannel[generalKey], true)

    state = chatReducer(state, { type: 'LOAD_SUCCESS', channelKey: generalKey, messages: [msg] })
    assert.deepEqual(state.messagesByChannel[generalKey], [msg])

    // Revisiting general via LOAD_START wipes previous messages before fetching fresh ones.
    state = chatReducer(state, { type: 'LOAD_START', channelKey: generalKey })
    assert.equal(state.messagesByChannel[generalKey], undefined)
    assert.equal(state.loadingByChannel[generalKey], true)

    // Loading into another channel and resetting clears only that channel on RESET_CHANNEL.
    state = chatReducer(state, { type: 'LOAD_SUCCESS', channelKey: generalKey, messages: [msg] })
    state = chatReducer(state, { type: 'LOAD_SUCCESS', channelKey: vocabKey, messages: [] })
    state = chatReducer(state, { type: 'RESET_CHANNEL', channelKey: generalKey })
    assert.equal(state.messagesByChannel[generalKey], undefined)
    assert.deepEqual(state.messagesByChannel[vocabKey], [])

    // RESET_STATE resets everything back to initial state on unmount / channel teardown.
    state = chatReducer(state, { type: 'RESET_STATE' })
    assert.deepEqual(state, INITIAL_CHAT_STATE)
  })

  it('deduplicates messages across load, storage, and optimistic reconciliation', () => {
    const channelKey = buildChannelKey('es', 'general')
    const storage = createMemoryStorage()

    const msg1: Message = {
      id: 'm-1',
      username: 'maria',
      role: 'helper',
      text: 'Hola',
      timestamp: '5:50 AM',
    }
    const msg2: Message = {
      id: 'm-2',
      username: 'lucas',
      role: 'learner',
      text: 'Buenos días',
      timestamp: '5:51 AM',
    }
    const blankId: Message = {
      id: '   ',
      username: 'ghost',
      role: 'learner',
      text: 'ignored',
      timestamp: '5:52 AM',
    }

    assert.deepEqual(deduplicateMessages([msg1, blankId, msg2, msg1]), [msg1, msg2])

    writeStoredChannelMessages(storage, channelKey, [msg1, msg1, msg2])
    assert.deepEqual(readStoredChannelMessages(storage, channelKey), [msg1, msg2])

    let state = chatReducer(INITIAL_CHAT_STATE, {
      type: 'LOAD_SUCCESS',
      channelKey,
      messages: [msg1, msg1, msg2],
    })
    assert.deepEqual(state.messagesByChannel[channelKey], [msg1, msg2])

    // Reconcile optimistic message with server-assigned ID without duplicating.
    const optimistic: Message = {
      id: 'opt-1',
      username: 'lucas',
      role: 'learner',
      text: 'Gracias',
      timestamp: '5:53 AM',
      isOwn: true,
    }
    const serverConfirmed: Message = {
      ...optimistic,
      id: 'srv-99',
    }
    state = chatReducer(state, { type: 'APPEND_MESSAGE', channelKey, message: optimistic })
    state = chatReducer(state, {
      type: 'RECONCILE_MESSAGE',
      channelKey,
      optimisticId: 'opt-1',
      message: serverConfirmed,
    })
    // Calling reconcile again (e.g., if already merged) remains idempotent.
    state = chatReducer(state, {
      type: 'RECONCILE_MESSAGE',
      channelKey,
      optimisticId: 'opt-1',
      message: serverConfirmed,
    })
    assert.deepEqual(state.messagesByChannel[channelKey], [msg1, msg2, serverConfirmed])
  })
})
