import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { resetPassword } from '../api/authApi'
import './ForgotPasswordPage.css'

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const token = searchParams.get('token') ?? ''

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')

    if (!token) {
      setError('This password reset link is missing its token.')
      return
    }

    if (password.length < 6) {
      setError('Your password must be at least 6 characters long.')
      return
    }

    if (password !== confirmPassword) {
      setError('Your passwords do not match.')
      return
    }

    setLoading(true)

    try {
      const message = await resetPassword(token, password)
      navigate('/login', {
        replace: true,
        state: { message },
      })
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to reset your password.'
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

        <h1 className="login-card-title">Reset Password</h1>

        <p className="login-card-subtitle">
          Enter your new password below.
        </p>

        <form className="login-form" onSubmit={handleSubmit}>
          {error && (
            <p className="login-form-notice" role="alert">
              {error}
            </p>
          )}

          <label className="login-form-label" htmlFor="password">
            New Password
          </label>

          <input
            className="login-form-input"
            id="password"
            type="password"
            placeholder="Enter your new password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
            autoComplete="new-password"
          />

          <label className="login-form-label" htmlFor="confirmPassword">
            Confirm New Password
          </label>

          <input
            className="login-form-input"
            id="confirmPassword"
            type="password"
            placeholder="Confirm your new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            minLength={6}
            autoComplete="new-password"
          />

          <button
            type="submit"
            className="login-form-submit"
            disabled={loading || !token}
          >
            {loading ? 'Resetting...' : 'Reset Password →'}
          </button>

          <p className="login-form-signup">
            <Link to="/login">Back to Login</Link>
          </p>
        </form>
      </article>
    </main>
  )
}
