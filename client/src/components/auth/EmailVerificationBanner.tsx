import { useEffect, useRef, useState } from 'react'
import { MailWarning, LoaderCircle } from 'lucide-react'

import { useAuth } from '../../hooks/useAuth'
import { ApiError } from '../../api/client'
import { emailVerificationApi } from '../../api/email-verification.api'

export default function EmailVerificationBanner() {
  const { user, token } = useAuth()

  if (!user || !token || user.emailVerifiedAt) {
    return null
  }

  return <VerificationBannerSession key={`${user.id}:${token}`} />
}

function VerificationBannerSession() {
  const { user, token, refreshUser, logout } = useAuth()

  const [busy, setBusy] = useState(false)
  const [remaining, setRemaining] = useState(0)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  const lock = useRef(false)
  const deadline = useRef(0)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setRemaining(
        Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000))
      )
    }, 1000)

    return () => window.clearInterval(timer)
  }, [])

  function startCooldown(seconds: number) {
    deadline.current = Date.now() + seconds * 1000
    setRemaining(seconds)
  }

  async function sendEmail() {
    if (
      !token ||
      lock.current ||
      deadline.current > Date.now()
    ) {
      return
    }

    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')

    try {
      const response = await emailVerificationApi.request(token)

      if (sessionStorage.getItem('clientflow_token') !== token) {
        return
      }

      if (response.code === 'ALREADY_VERIFIED') {
        await refreshUser()
        setMessage('Your email is already verified.')
      } else if (response.code === 'VERIFICATION_SENT') {
        setSent(true)
        startCooldown(60)
        setMessage(
          'Verification email sent. Check your inbox and spam folder.'
        )
      } else {
        throw new Error('Unexpected verification response')
      }
    } catch (err) {
      if (sessionStorage.getItem('clientflow_token') !== token) {
        return
      }

      if (err instanceof ApiError) {
        if (err.status === 401) {
          logout()
          return
        }

        if (err.code === 'VERIFICATION_COOLDOWN') {
          startCooldown(err.retryAfterSeconds ?? 60)
          setError('Please wait before requesting another email.')
        } else if (err.code === 'DELIVERY_UNAVAILABLE') {
          setError(
            'Email delivery is currently unavailable. Please try again later.'
          )
        } else if (err.code === 'DELIVERY_FAILED') {
          startCooldown(err.retryAfterSeconds ?? 60)
          setError('Email delivery failed. Please try again after the cooldown.')
        } else if (err.status === 429) {
          startCooldown(err.retryAfterSeconds ?? 60)
          setError('Too many requests. Please try again later.')
        } else {
          setError('Unable to request a verification email.')
        }
      } else {
        setError('Unable to complete the request. Please try again.')
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <section
      aria-label="Email verification"
      className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
          <MailWarning size={23} />
        </div>

        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-slate-900">
            Verify your email address
          </h2>

          <p className="mt-1 break-words text-sm leading-6 text-slate-600">
            Confirm ownership of {user?.email} to secure your account.
          </p>

          {message && (
            <p role="status" className="mt-3 text-sm font-medium text-green-700">
              {message}
            </p>
          )}

          {error && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {error}
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={busy || remaining > 0}
          onClick={() => void sendEmail()}
          className="flex shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy && <LoaderCircle size={16} className="animate-spin" />}
          {busy
            ? 'Sending...'
            : remaining > 0
              ? `Retry in ${remaining}s`
              : sent
                ? 'Resend email'
                : 'Send verification email'}
        </button>
      </div>
    </section>
  )
}
