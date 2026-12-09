import { getPendingInvitationToken } from '../../utils/invitation-link'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  MailCheck,
  ShieldCheck,
  LoaderCircle,
  AlertCircle,
} from 'lucide-react'

import { useAuth } from '../../hooks/useAuth'
import { ApiError } from '../../api/client'
import { emailVerificationApi } from '../../api/email-verification.api'
import { publishEmailVerified } from '../../utils/auth-sync'

import {
  getPendingVerificationToken,
  clearPendingVerificationToken,
} from '../../utils/verification-link'

export default function VerifyEmail() {
  const { user, token, isLoading } = useAuth()

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      {isLoading ? (
        <LoaderCircle className="animate-spin text-blue-600" />
      ) : (
        <VerificationSession
          key={`${user?.id ?? 'guest'}:${token ?? ''}`}
        />
      )}
    </div>
  )
}

function VerificationSession() {
  const { user, token, refreshUser, logout } = useAuth()

  const [linkToken, setLinkToken] = useState(
    getPendingVerificationToken
  )

  const [busy, setBusy] = useState(false)
  const [completed, setCompleted] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const lock = useRef(false)

  useEffect(() => {
    if (user?.emailVerifiedAt) {
      clearPendingVerificationToken()
    }
  }, [user?.emailVerifiedAt])

  async function confirmEmail() {
    if (!token || !linkToken || lock.current) return

    lock.current = true
    setBusy(true)
    setError('')
    setNotice('')

    try {
      const result = await emailVerificationApi.confirm(
        token,
        linkToken
      )

      if (sessionStorage.getItem('clientflow_token') !== token) {
        return
      }

      if (
        result.code !== 'EMAIL_VERIFIED' &&
        result.code !== 'ALREADY_VERIFIED'
      ) {
        throw new Error('Unexpected verification response')
      }

      clearPendingVerificationToken()
      setLinkToken(null)
      setCompleted(true)

      if (user) {
        publishEmailVerified(user.id)
      }

      try {
        await refreshUser()
      } catch {
        setNotice(
          'Email verified. Sign in again if your account status has not updated.'
        )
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

        if (err.code === 'EXPIRED_TOKEN') {
          clearPendingVerificationToken()
          setLinkToken(null)
          setError('This link has expired. Request a new verification email.')
        } else if (err.code === 'INVALID_TOKEN') {
          setError(
            'This link is invalid, already used, or belongs to another account.'
          )
        } else if (err.status === 429) {
          setError('Too many attempts. Please try again later.')
        } else {
          setError('Unable to verify your email. Please try again.')
        }
      } else {
        setError('Unable to verify your email. Please try again.')
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function discardLink() {
    clearPendingVerificationToken()
    setLinkToken(null)
  }

  const verified = completed || Boolean(user?.emailVerifiedAt)
  const hasInvitation = Boolean(getPendingInvitationToken())

  return (
    <main className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
      <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
        {verified ? <ShieldCheck size={32} /> : <MailCheck size={32} />}
      </div>

      <h1 className="text-center text-2xl font-bold text-slate-900">
        {verified ? 'Email verified' : 'Verify your email'}
      </h1>

      <p className="mt-3 text-center text-sm leading-6 text-slate-500">
        {verified
          ? 'Your account email address has been verified.'
          : 'Confirm ownership of your email address to secure your ClientFlow account.'}
      </p>

      {user && (
        <div className="mt-6 break-all rounded-xl bg-slate-50 p-4 text-sm">
          <p className="text-slate-500">Signed in as</p>
          <p className="mt-1 font-semibold text-slate-900">
            {user.email}
          </p>
        </div>
      )}

      {error && (
        <div role="alert" className="mt-5 flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle size={18} className="shrink-0" />
          {error}
        </div>
      )}

      {verified && !hasInvitation && (
        <p className="mt-4 rounded-xl bg-blue-50 p-4 text-sm text-blue-700">
          Joining a team? Return to your original invitation tab
          or reopen the workspace invitation email to finish joining.
        </p>
      )}

      {notice && (
        <p role="status" className="mt-4 text-sm text-slate-600">
          {notice}
        </p>
      )}

      <div className="mt-6 space-y-3">
        {verified ? (
          <Link
            to={verified && hasInvitation ? '/accept-invitation' : '/dashboard'}
            onClick={discardLink}
            className="block rounded-xl bg-blue-600 px-4 py-3 text-center text-sm font-semibold text-white hover:bg-blue-700"
          >
            {hasInvitation ? 'Continue to invitation' : 'Continue to dashboard'}
          </Link>
        ) : !user || !token ? (
          <Link
            to="/login"
            state={{ returnTo: '/verify-email' }}
            className="block rounded-xl bg-blue-600 px-4 py-3 text-center text-sm font-semibold text-white hover:bg-blue-700"
          >
            Sign in to continue
          </Link>
        ) : linkToken ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void confirmEmail()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {busy && <LoaderCircle size={18} className="animate-spin" />}
            {busy ? 'Verifying...' : 'Confirm email address'}
          </button>
        ) : (
          <p role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
            No valid verification link is available. Reopen your email link or request a new one from your dashboard.
          </p>
        )}

        {!verified && (
          <Link
            to={verified && hasInvitation ? '/accept-invitation' : '/dashboard'}
            onClick={discardLink}
            className="block py-2 text-center text-sm font-medium text-slate-600 hover:text-blue-600"
          >
            Cancel and return to dashboard
          </Link>
        )}

        {user && !verified && (
          <button
            type="button"
            disabled={busy}
            onClick={logout}
            className="w-full py-2 text-sm text-slate-500 hover:text-slate-900"
          >
            Sign out
          </button>
        )}
      </div>
    </main>
  )
}
