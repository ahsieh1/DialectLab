import { useEffect, useRef } from 'react'
import type { Message } from '../hooks/useChat'
import { ChatMessage } from './ChatMessage'
import './MessageList.css'

export type Props = {
  messages: Message[]
  loading: boolean
  error?: string
  channelName: string
  languageName: string
}

export function MessageList({
  messages,
  loading,
  error,
  channelName,
  languageName,
}: Props) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!loading && messages.length > 0) {
      bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' })
    }
  }, [loading, messages])

  if (loading) {
    return (
      <section className="message-list" aria-label="Messages">
        <p className="message-list-loading">
          Loading #{channelName} messages…
        </p>
      </section>
    )
  }

  if (error && messages.length === 0) {
    return (
      <section className="message-list" aria-label="Messages">
        <p className="message-list-error" role="alert">
          {error}
        </p>
      </section>
    )
  }

  if (messages.length === 0) {
    return (
      <section className="message-list" aria-label="Messages">
        <div className="message-list-empty">
          <p className="message-list-empty-title">
            No messages in #{channelName} yet
          </p>
          <p className="message-list-empty-subtitle">
            Start the conversation in the {languageName} #{channelName} channel.
          </p>
        </div>
      </section>
    )
  }

  return (
    <section className="message-list" aria-label="Messages">
      {messages.map((msg) => (
        <ChatMessage key={msg.id} message={msg} />
      ))}
      <div ref={bottomRef} />
    </section>
  )
}
