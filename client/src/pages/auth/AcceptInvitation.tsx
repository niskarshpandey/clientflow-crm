import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  UsersRound,
  ShieldCheck,
  LoaderCircle,
  AlertCircle
} from 'lucide-react'

import { useAuth } from '../../hooks/useAuth'
import { ApiError } from '../../api/client'
import { invitationApi } from '../../api/invitation.api'
import { emailVerificationApi } from '../../api/email-verification.api'

import {
  getPendingInvitationToken,
  clearPendingInvitationToken
} from '../../utils/invitation-link'

const primary =
  'block w-full rounded-xl bg-blue-600 px-4 py-3 text-center text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60'

const secondary =
  'block w-full rounded-xl border border-slate-200 px-4 py-3 text-center text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60'

export default function AcceptInvitation() {
  const { user, token, isLoading } = useAuth()

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      {isLoading ? (
        <LoaderCircle className="animate-spin text-blue-600" />
      ) : (
        <InvitationSession
          key={(user?.id ?? 'guest') + ':' + (token ?? '')}
        />
      )}
    </div>
  )
}

function InvitationSession() {
  const { user, token, logout, refreshUser } = useAuth()

  const [linkToken, setLinkToken] = useState(
    getPendingInvitationToken
  )

  const [busy, setBusy] = useState(false)
  const [completed, setCompleted] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const lock = useRef(false)

  function discard() {
    clearPendingInvitationToken()
    setLinkToken(null)
  }

  async function runAction(action: 'accept' | 'verify' | 'refresh') {
    if (!token || !user || !linkToken || lock.current) return

    lock.current = true
    setBusy(true)
    setError('')
    setNotice('')

    try {
      if (action === 'verify') {
        const result = await emailVerificationApi.request(token)

        if (sessionStorage.getItem('clientflow_token') !== token) return

        if (result.code === 'ALREADY_VERIFIED') {
          await refreshUser()
        } else {
          setNotice(
            'Verification email sent. Verify your email, then return here and refresh your account status.'
          )
        }

        return
      }

      if (action === 'refresh') {
        await refreshUser()
        return
      }

      const result = await invitationApi.accept(
        token,
        linkToken
      )

      if (sessionStorage.getItem('clientflow_token') !== token) return

      if (
        result.code !== 'INVITATION_ACCEPTED' ||
        result.data.userId !== user.id
      ) {
        throw new Error('Unexpected invitation response')
      }

      if (getPendingInvitationToken() === linkToken) {
        clearPendingInvitationToken()
      }

      setLinkToken(null)
      setCompleted(true)

    } catch (err) {
      if (sessionStorage.getItem('clientflow_token') !== token) return

      if (err instanceof ApiError) {
        if (err.status === 401) {
          logout()
          return
        }

        switch (err.code) {
          case 'EMAIL_NOT_VERIFIED':
            setError('Verify your email before joining.')
            break

          case 'INVITATION_EXPIRED':
            discard()
            setError('This invitation has expired. Ask your administrator for a new invitation.')
            break

          case 'INVALID_INVITATION':
            setError('This invitation is invalid, cancelled, already used, or belongs to another email address.')
            break

          case 'ALREADY_MEMBER':
            discard()
            setError('You are already a member of this workspace. Open your workspace list.')
            break

          case 'DELIVERY_UNAVAILABLE':
          case 'DELIVERY_FAILED':
            setError('Email delivery is currently unavailable. Please try again later.')
            break

          default:
            setError(
              err.status === 429
                ? 'Too many attempts. Please wait before trying again.'
                : 'Unable to complete this request. Please try again.'
            )
        }
      } else {
        setError('Unable to complete this request. Please try again.')
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <main className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
        {completed ? <ShieldCheck size={32} /> : <UsersRound size={32} />}
      </div>

      <h1 className="text-center text-2xl font-bold text-slate-900">
        {completed ? 'Welcome to your team!' : 'Join your workspace'}
      </h1>

      <p className="mt-3 text-center text-sm leading-6 text-slate-500">
        {completed
          ? 'Your invitation has been accepted successfully.'
          : 'Accept your ClientFlow invitation to collaborate with your team.'}
      </p>

      {user && (
        <div className="mt-6 break-all rounded-xl bg-slate-50 p-4 text-sm">
          <p className="text-slate-500">Signed in as</p>
          <p className="mt-1 font-semibold text-slate-900">{user.email}</p>
        </div>
      )}

      {error && (
        <div role="alert" className="mt-5 flex gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle size={18} className="shrink-0" />
          {error}
        </div>
      )}

      {notice && (
        <p role="status" className="mt-5 rounded-xl bg-blue-50 p-3 text-sm text-blue-700">
          {notice}
        </p>
      )}

      <div className="mt-6 space-y-3">
        {completed ? (
          <Link to="/workspaces" className={primary}>
            Open my workspaces
          </Link>
        ) : !linkToken ? (
          <>
            <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
              No active invitation link is available. Reopen the original invitation email.
            </p>
            <Link to="/workspaces" className={secondary}>
              Open my workspaces
            </Link>
          </>
        ) : !user || !token ? (
          <>
            <Link
              to="/login"
              state={{ returnTo: '/accept-invitation' }}
              className={primary}
            >
              Sign in to accept
            </Link>

            <Link
              to="/register"
              state={{ returnTo: '/accept-invitation' }}
              className={secondary}
            >
              Create an account
            </Link>

            <p className="text-center text-xs text-slate-500">
              Use the email address that received your invitation.
            </p>
          </>
        ) : !user.emailVerifiedAt ? (
          <>
            <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
              Your email address must be verified before joining.
            </p>

            <button
              disabled={busy}
              onClick={() => void runAction('verify')}
              className={primary}
            >
              Send verification email
            </button>

            <button
              disabled={busy}
              onClick={() => void runAction('refresh')}
              className={secondary}
            >
              Refresh verification status
            </button>
          </>
        ) : (
          <button
            disabled={busy}
            onClick={() => void runAction('accept')}
            className={primary}
          >
            {busy ? 'Processing...' : 'Accept invitation'}
          </button>
        )}

        {user && !completed && (
          <button
            disabled={busy}
            onClick={logout}
            className={secondary}
          >
            Switch account
          </button>
        )}

        {!completed && (
          <Link
            to="/dashboard"
            onClick={event => {
              if (busy) {
                event.preventDefault()
                return
              }

              discard()
            }}
            className="block py-2 text-center text-sm text-slate-500 hover:text-blue-600"
          >
            Cancel invitation
          </Link>
        )}
      </div>
    </main>
  )
}
