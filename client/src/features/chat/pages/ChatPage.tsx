import { Navigate, useLocation, useNavigate, useParams } from 'react-router'
import { ChatSidebar } from '../components/ChatSidebar'
import { ChatHeader } from '../components/ChatHeader'
import { MessageList } from '../components/MessageList'
import { MessageInput } from '../components/MessageInput'
import { useChat } from '../hooks/useChat'
import { useAuth } from '../../auth/hooks/useAuth'
import {
  type Channel,
  type ChatRole,
  DEFAULT_CHANNELS,
  buildChannelKey,
  normalizeLanguageCode,
  resolveChannel,
} from '../state/chatStore'
import './ChatPage.css'

const LANGUAGE_NAMES: Record<string, string> = {
  es: 'Spanish',
  fr: 'French',
  jp: 'Japanese',
  cn: 'Mandarin',
  de: 'German',
  br: 'Portuguese',
  sa: 'Arabic',
  kr: 'Korean',
}

function readRoleFromState(state: unknown): ChatRole {
  if (typeof state === 'object' && state !== null && 'role' in state) {
    const role = (state as { role?: unknown }).role
    if (role === 'helper' || role === 'learner') {
      return role
    }
  }
  return 'learner'
}

type ChatRoomProps = {
  languageCode: string
  channel: Channel
  role: ChatRole
  locationState: unknown
}

function ChatRoom({
  languageCode,
  channel,
  role,
  locationState,
}: ChatRoomProps) {
  const navigate = useNavigate()
  const { logout } = useAuth()

  function handleLogout() {
    logout()
    navigate('/login', { replace: true })
  }
  const { messages, channels, loading, error, onlineCount, sendMessage } = useChat(
    languageCode,
    channel.id,
    { role }
  )

  const currentChannel = channels.find((ch) => ch.id === channel.id) ?? channel
  const channelKey = buildChannelKey(languageCode, currentChannel.id)
  const languageName =
    LANGUAGE_NAMES[languageCode] ?? languageCode.toUpperCase()

  function handleChannelSelect(nextChannelId: string) {
    const targetChannel = resolveChannel(channels, nextChannelId)
    if (!targetChannel || targetChannel.id === currentChannel.id) {
      return
    }
    navigate(`/chat/${languageCode}/${targetChannel.id}`, {
      state: locationState,
    })
  }

  return (
    <main className="chat-page">
      <ChatSidebar
        languageCode={languageCode}
        languageName={languageName}
        channels={channels}
        activeChannel={currentChannel.id}
        onChannelSelect={handleChannelSelect}
        onlineCount={onlineCount}
      />
      <section className="chat-page-main">
        <div className="chat-page-actions">
          <button
            type="button"
            className="logout-button"
            onClick={handleLogout}
          >
            Log Out
          </button>
        </div>
        <ChatHeader
          channelName={currentChannel.name}
          channelDescription={currentChannel.description ?? ''}
          onlineCount={onlineCount}
        />
        <MessageList
          key={channelKey}
          messages={messages}
          loading={loading}
          error={error}
          channelName={currentChannel.name}
          languageName={languageName}
        />
        <MessageInput
          key={channelKey}
          channelName={currentChannel.name}
          onSend={sendMessage}
        />
      </section>
    </main>
  )
}

export function ChatPage() {
  const { languageCode = 'es', channelId } = useParams<{
    languageCode: string
    channelId?: string
  }>()
  const location = useLocation()

  const normalizedLang = normalizeLanguageCode(languageCode) || 'es'
  const matchedChannel = resolveChannel(DEFAULT_CHANNELS, channelId)
  const fallbackChannel = DEFAULT_CHANNELS[0]
  const resolvedChannel = matchedChannel ?? fallbackChannel
  const activeChannelId = resolvedChannel.id

  const needsCanonicalRedirect =
    !channelId ||
    !matchedChannel ||
    languageCode !== normalizedLang ||
    channelId !== activeChannelId

  if (needsCanonicalRedirect) {
    return (
      <Navigate
        to={`/chat/${normalizedLang}/${activeChannelId}`}
        replace
        state={location.state}
      />
    )
  }

  const role = readRoleFromState(location.state)
  const channelKey = buildChannelKey(normalizedLang, activeChannelId)

  return (
    <ChatRoom
      key={channelKey}
      languageCode={normalizedLang}
      channel={resolvedChannel}
      role={role}
      locationState={location.state}
    />
  )
}
