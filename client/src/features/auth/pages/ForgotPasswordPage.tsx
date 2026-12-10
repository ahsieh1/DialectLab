import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { requestPasswordReset } from '../api/authApi'
import './ForgotPasswordPage.css'

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setNotice('')
    setError('')
    setLoading(true)

    try {
      const message = await requestPasswordReset(email)
      setNotice(message)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to submit your request.'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="login-page">
      <article className="login-card">
        <div className="login-card-gradient" aria-hidden="true" />

        <header className="login-card-logo">
          <span className="login-card-globe">🌐</span>
          <span className="login-card-brand">DialectLab</span>
        </header>

        <h1 className="login-card-title">Forgot Password?</h1>

        <p className="login-card-subtitle">
          Enter the email address associated with your account. If it matches,
          we'll send you a password reset link.
        </p>

        <form className="login-form" onSubmit={handleSubmit}>
          {notice && (
            <p className="login-form-notice" role="status">
              {notice}
            </p>
          )}

          {error && (
            <p className="login-form-notice" role="alert">
              {error}
            </p>
          )}

          <label className="login-form-label" htmlFor="email">
            Email Address
          </label>

          <input
            className="login-form-input"
            id="email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />

          <button
            type="submit"
            className="login-form-submit"
            disabled={loading}
          >
            {loading ? 'Sending...' : 'Send Password Reset Email →'}
          </button>

          <p className="login-form-signup">
            Remember your password? <Link to="/login">Back to Login</Link>
          </p>
        </form>
      </article>
    </main>
  )
}