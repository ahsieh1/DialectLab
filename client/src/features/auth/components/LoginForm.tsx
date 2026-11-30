import { type FormEvent, useState } from 'react'
import { Link } from 'react-router'
import './LoginForm.css'

export type Props = {
  onSubmit: (email: string, password: string) => void
  loading?: boolean
  error?: string
  notice?: string
}

export function LoginForm({ onSubmit, loading, error, notice }: Props) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    onSubmit(email, password)
  }

  return (
    <form className="login-form" onSubmit={handleSubmit}>
      {notice && !error && (
        <p className="login-form-notice" role="status">
          {notice}
        </p>
      )}
      {error && <p className="login-form-error" role="alert">{error}</p>}

      <label className="login-form-label" htmlFor="email">
        Email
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

      <label className="login-form-label" htmlFor="password">
        Password
      </label>
      <div className="login-form-password-wrapper">
        <input
          className="login-form-input"
          id="password"
          type={showPassword ? 'text' : 'password'}
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
        />
        <button
          type="button"
          className="login-form-toggle-password"
          onClick={() => setShowPassword((v) => !v)}
          aria-label={showPassword ? 'Hide password' : 'Show password'}
        >
          {showPassword ? '🙈' : '👁️'}
        </button>
      </div>

      <div className="login-form-forgot">
        <Link to="/forgot-password">Forgot password?</Link>
      </div>

      <button
        type="submit"
        className="login-form-submit"
        disabled={loading}
      >
        {loading ? 'Signing in…' : 'Sign In →'}
      </button>

      <div className="login-form-divider">
        <span>or</span>
      </div>

      <p className="login-form-signup">
        Don&apos;t have an account?{' '}
        <Link to="/signup">Create one here.</Link>
      </p>
    </form>
  )
}
