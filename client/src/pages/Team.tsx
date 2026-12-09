import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'

import {
  UsersRound,
  UserPlus,
  Mail,
  ShieldCheck,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Trash2
} from 'lucide-react'

import { teamApi } from '../api/team.api'
import { ApiError } from '../api/client'

import type {
  TeamMember,
  TeamInvitation,
  MemberRole,
  InvitationRole,
  Paginated
} from '../api/team.api'

import { useAuth } from '../hooks/useAuth'
import { useWorkspace } from '../hooks/useWorkspace'

const roleLabels: Record<MemberRole, string> = {
  ADMIN: 'Administrator',
  SUB_ADMIN: 'Sub Administrator',
  USER: 'Team Member'
}

const statusStyles = {
  PENDING: 'bg-amber-50 text-amber-700',
  ACCEPTED: 'bg-emerald-50 text-emerald-700',
  CANCELLED: 'bg-slate-100 text-slate-600',
  EXPIRED: 'bg-red-50 text-red-700'
}

const primary =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50'

const secondary =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50'

const field =
  'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:opacity-50'

function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'ALREADY_MEMBER') {
      return 'This employee is already a workspace member.'
    }

    if (error.code === 'ALREADY_INVITED') {
      return 'A pending invitation already exists for this email.'
    }

    if (error.code === 'DELIVERY_FAILED') {
      return 'Invitation created, but email delivery could not be confirmed. Cancel the pending invitation before trying again.'
    }

    if (error.status === 429 && error.retryAfterSeconds) {
      return `Too many requests. Try again after ${error.retryAfterSeconds} seconds.`
    }

    return error.message
  }

  return error instanceof Error
    ? error.message
    : 'Something went wrong. Please try again.'
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString()
}

function Pagination({
  page,
  totalPages,
  disabled,
  onChange
}: {
  page: number
  totalPages: number
  disabled: boolean
  onChange: (page: number) => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4">
      <p className="text-sm text-slate-500">
        Page {page} of {Math.max(1, totalPages)}
      </p>

      <div className="flex gap-2">
        <button
          type="button"
          className={secondary}
          disabled={disabled || page <= 1}
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft size={16} />
          Previous
        </button>

        <button
          type="button"
          className={secondary}
          disabled={disabled || page >= totalPages}
          onClick={() => onChange(page + 1)}
        >
          Next
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

export default function Team() {
  const { user, token } = useAuth()
  const { activeWorkspace } = useWorkspace()

  const workspaceId = activeWorkspace?.id
  const workspaceRole = activeWorkspace?.role
  const userId = user?.id

  const isAdmin = workspaceRole === 'ADMIN'

  const isPersonal =
    activeWorkspace?.slug.startsWith('personal-') ?? true

  const canReadMembers =
    isAdmin || workspaceRole === 'SUB_ADMIN'

  const canManageInvitations =
    isAdmin && !isPersonal

  const canSendInvitation =
    canManageInvitations && Boolean(user?.emailVerifiedAt)

  const [tab, setTab] =
    useState<'members' | 'invitations'>('members')

  const [members, setMembers] =
    useState<Paginated<TeamMember> | null>(null)

  const [invitations, setInvitations] =
    useState<Paginated<TeamInvitation> | null>(null)

  const [memberPage, setMemberPage] = useState(1)
  const [invitationPage, setInvitationPage] = useState(1)
  const [revision, setRevision] = useState(0)

  const [loadingMembers, setLoadingMembers] = useState(true)
  const [loadingInvitations, setLoadingInvitations] = useState(true)

  const [memberError, setMemberError] = useState('')
  const [invitationError, setInvitationError] = useState('')
  const [actionError, setActionError] = useState('')
  const [success, setSuccess] = useState('')

  const [inviteOpen, setInviteOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [inviteRole, setInviteRole] =
    useState<InvitationRole>('USER')

  const [busy, setBusy] = useState(false)

  const actionLock = useRef(false)

  useEffect(() => {
    if (!token || !workspaceId || !canReadMembers) return

    let active = true

    async function load() {
      setLoadingMembers(true)
      setMemberError('')

      try {
        const response = await teamApi.listMembers(
          token!,
          workspaceId!,
          memberPage
        )

        if (!active) return

        const lastPage = Math.max(
          1,
          response.data.pagination.totalPages
        )

        if (memberPage > lastPage) {
          setMemberPage(lastPage)
          return
        }

        setMembers(response.data)
      } catch (error) {
        if (active) {
          setMembers(null)
          setMemberError(errorMessage(error))
        }
      } finally {
        if (active) setLoadingMembers(false)
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [
    token,
    workspaceId,
    canReadMembers,
    memberPage,
    revision
  ])

  useEffect(() => {
    if (!token || !workspaceId || !canManageInvitations) return

    let active = true

    async function load() {
      setLoadingInvitations(true)
      setInvitationError('')

      try {
        const response = await teamApi.listInvitations(
          token!,
          workspaceId!,
          invitationPage
        )

        if (!active) return

        const lastPage = Math.max(
          1,
          response.data.pagination.totalPages
        )

        if (invitationPage > lastPage) {
          setInvitationPage(lastPage)
          return
        }

        setInvitations(response.data)
      } catch (error) {
        if (active) {
          setInvitations(null)
          setInvitationError(errorMessage(error))
        }
      } finally {
        if (active) setLoadingInvitations(false)
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [
    token,
    workspaceId,
    canManageInvitations,
    invitationPage,
    revision
  ])

  function refresh() {
    setRevision(value => value + 1)
  }

  async function performAction(
    action: () => Promise<unknown>,
    message: string
  ) {
    if (actionLock.current) return false

    actionLock.current = true
    setBusy(true)
    setActionError('')
    setSuccess('')

    try {
      await action()
      setSuccess(message)
      return true
    } catch (error) {
      setActionError(errorMessage(error))
      return false
    } finally {
      refresh()
      setBusy(false)
      actionLock.current = false
    }
  }

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!token || !workspaceId || !canSendInvitation) return

    const normalizedEmail = email.trim().toLowerCase()

    if (!normalizedEmail || normalizedEmail.length > 254) {
      setActionError('Enter a valid email address.')
      return
    }

    const sent = await performAction(
      () => teamApi.sendInvitation(
        token,
        workspaceId,
        normalizedEmail,
        inviteRole
      ),
      'Invitation email accepted for delivery.'
    )

    setInvitationPage(1)
    setTab('invitations')

    if (sent) {
      setEmail('')
      setInviteRole('USER')
      setInviteOpen(false)
    }
  }

  async function handleCancel(invitation: TeamInvitation) {
    if (!token || !workspaceId || !canManageInvitations) return
    if (invitation.status !== 'PENDING') return

    if (!window.confirm(`Cancel invitation for ${invitation.email}?`)) {
      return
    }

    await performAction(
      () => teamApi.cancelInvitation(
        token,
        workspaceId,
        invitation.id
      ),
      'Invitation cancelled successfully.'
    )
  }

  async function handleRole(member: TeamMember, role: MemberRole) {
    if (!token || !workspaceId || !isAdmin) return
    if (member.userId === userId || role === member.role) return

    if (!window.confirm(
      `Change ${member.user.name}'s role to ${roleLabels[role]}?`
    )) {
      return
    }

    await performAction(
      () => teamApi.updateMemberRole(
        token,
        workspaceId,
        member.id,
        role
      ),
      'Member role updated successfully.'
    )
  }

  async function handleRemove(member: TeamMember) {
    if (!token || !workspaceId || !isAdmin) return
    if (member.userId === userId) return

    if (!window.confirm(
      `Remove ${member.user.name} from this workspace?`
    )) {
      return
    }

    await performAction(
      () => teamApi.removeMember(
        token,
        workspaceId,
        member.id
      ),
      'Member removed successfully.'
    )
  }

  if (!activeWorkspace || !user || !token) {
    return (
      <p role="status" className="text-sm text-slate-500">
        Loading workspace...
      </p>
    )
  }

  const showInvitations =
    tab === 'invitations' && canManageInvitations

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-indigo-100 p-3 text-indigo-700">
            <UsersRound size={26} />
          </div>

          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Team Management
            </h1>

            <p className="mt-1 text-sm text-slate-500">
              Manage members and access in {activeWorkspace.name}.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={secondary}
            disabled={busy}
            onClick={refresh}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          {canManageInvitations && (
            <button
              type="button"
              className={primary}
              disabled={busy || !canSendInvitation}
              aria-expanded={inviteOpen}
              onClick={() => setInviteOpen(value => !value)}
            >
              <UserPlus size={18} />
              Invite employee
            </button>
          )}
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <UsersRound size={22} className="mb-3 text-indigo-600" />
          <p className="text-sm text-slate-500">Team members</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {canReadMembers && members && !loadingMembers
              ? members.pagination.total
              : '-'}
          </p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <ShieldCheck size={22} className="mb-3 text-indigo-600" />
          <p className="text-sm text-slate-500">Your role</p>
          <p className="mt-2 font-semibold text-slate-900">
            {roleLabels[activeWorkspace.role]}
          </p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <Mail size={22} className="mb-3 text-indigo-600" />
          <p className="text-sm text-slate-500">Total invitations</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {canManageInvitations && invitations && !loadingInvitations
              ? invitations.pagination.total
              : '-'}
          </p>
        </section>
      </div>

      {isPersonal && (
        <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
          Employee invitations are available in business workspaces only.
        </p>
      )}

      {canManageInvitations && !user.emailVerifiedAt && (
        <p role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
          Verify your email before inviting employees.
        </p>
      )}

      {actionError && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
          {actionError}
        </p>
      )}

      {success && (
        <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-700">
          {success}
        </p>
      )}

      {inviteOpen && canSendInvitation && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-slate-900">
            Invite a new employee
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            Send a secure invitation to join this workspace.
          </p>

          <form onSubmit={handleInvite} className="mt-5 space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="employee-email" className="mb-2 block text-sm font-medium">
                  Employee email
                </label>

                <input
                  id="employee-email"
                  type="email"
                  value={email}
                  required
                  maxLength={254}
                  disabled={busy}
                  onChange={event => setEmail(event.target.value)}
                  placeholder="employee@company.com"
                  className={field}
                />
              </div>

              <div>
                <label htmlFor="employee-role" className="mb-2 block text-sm font-medium">
                  Workspace role
                </label>

                <select
                  id="employee-role"
                  value={inviteRole}
                  disabled={busy}
                  onChange={event =>
                    setInviteRole(event.target.value as InvitationRole)
                  }
                  className={field}
                >
                  <option value="USER">Team Member</option>
                  <option value="SUB_ADMIN">Sub Administrator</option>
                </select>
              </div>
            </div>

            <p className="text-xs text-slate-500">
              {inviteRole === 'USER'
                ? 'Access assigned CRM records and update assigned task status.'
                : 'Manage scoped assignments and create CRM records.'}
            </p>

            <div className="flex flex-wrap gap-2">
              <button type="submit" className={primary} disabled={busy}>
                <Mail size={16} />
                {busy ? 'Processing...' : 'Send invitation'}
              </button>

              <button
                type="button"
                className={secondary}
                disabled={busy}
                onClick={() => setInviteOpen(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {!canReadMembers ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <ShieldCheck size={32} className="mx-auto text-slate-400" />

          <h2 className="mt-3 font-semibold text-slate-900">
            Limited team access
          </h2>

          <p className="mt-2 text-sm text-slate-500">
            Your current workspace role does not permit viewing the team directory.
          </p>
        </section>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap gap-2 border-b border-slate-200 p-4">
            <button
              type="button"
              aria-pressed={!showInvitations}
              disabled={busy}
              onClick={() => setTab('members')}
              className={!showInvitations ? primary : secondary}
            >
              Team members
            </button>

            {canManageInvitations && (
              <button
                type="button"
                aria-pressed={showInvitations}
                disabled={busy}
                onClick={() => setTab('invitations')}
                className={showInvitations ? primary : secondary}
              >
                Invitations
              </button>
            )}
          </div>

          {!showInvitations ? (
            <>
              {loadingMembers ? (
                <p role="status" className="p-8 text-center text-sm text-slate-500">
                  Loading team members...
                </p>
              ) : memberError ? (
                <p role="alert" className="p-5 text-sm text-red-600">
                  {memberError}
                </p>
              ) : !members?.items.length ? (
                <p className="p-8 text-center text-sm text-slate-500">
                  No team members found.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th scope="col" className="px-5 py-4">Employee</th>
                        <th scope="col" className="px-5 py-4">Role</th>
                        <th scope="col" className="px-5 py-4">Joined</th>
                        {isAdmin && (
                          <th scope="col" className="px-5 py-4">Actions</th>
                        )}
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100">
                      {members.items.map(member => {
                        const isSelf = member.userId === user.id

                        return (
                          <tr key={member.id}>
                            <td className="px-5 py-4">
                              <div className="flex items-center gap-3">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-100 font-semibold text-indigo-700">
                                  {member.user.name.slice(0, 2).toUpperCase()}
                                </div>

                                <div>
                                  <p className="font-medium text-slate-900">
                                    {member.user.name}
                                    {isSelf && ' (You)'}
                                  </p>

                                  <p className="mt-1 text-xs text-slate-500">
                                    {member.user.email}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="px-5 py-4">
                              {isAdmin && !isSelf ? (
                                <select
                                  aria-label={`Role for ${member.user.name}`}
                                  value={member.role}
                                  disabled={busy}
                                  onChange={event => {
                                    void handleRole(
                                      member,
                                      event.target.value as MemberRole
                                    )
                                  }}
                                  className={field}
                                >
                                  <option value="ADMIN">Administrator</option>
                                  <option value="SUB_ADMIN">Sub Administrator</option>
                                  <option value="USER">Team Member</option>
                                </select>
                              ) : (
                                <span className="whitespace-nowrap rounded-lg bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-700">
                                  {roleLabels[member.role]}
                                </span>
                              )}
                            </td>

                            <td className="whitespace-nowrap px-5 py-4 text-slate-500">
                              {formatDate(member.createdAt)}
                            </td>

                            {isAdmin && (
                              <td className="px-5 py-4">
                                {isSelf ? (
                                  <span className="text-xs text-slate-400">
                                    Current account
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    aria-label={`Remove ${member.user.name}`}
                                    onClick={() => {
                                      void handleRemove(member)
                                    }}
                                    className="inline-flex items-center gap-2 rounded-lg border border-red-200 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                                  >
                                    <Trash2 size={14} />
                                    Remove
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {members && (
                <Pagination
                  page={memberPage}
                  totalPages={members.pagination.totalPages}
                  disabled={busy || loadingMembers}
                  onChange={setMemberPage}
                />
              )}
            </>
          ) : (
            <>
              {loadingInvitations ? (
                <p role="status" className="p-8 text-center text-sm text-slate-500">
                  Loading invitations...
                </p>
              ) : invitationError ? (
                <p role="alert" className="p-5 text-sm text-red-600">
                  {invitationError}
                </p>
              ) : !invitations?.items.length ? (
                <div className="p-10 text-center">
                  <Mail size={30} className="mx-auto text-slate-400" />

                  <p className="mt-3 font-medium text-slate-700">
                    No invitations yet
                  </p>

                  <p className="mt-1 text-sm text-slate-500">
                    Invite employees to start building your team.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th scope="col" className="px-5 py-4">Email</th>
                        <th scope="col" className="px-5 py-4">Role</th>
                        <th scope="col" className="px-5 py-4">Status</th>
                        <th scope="col" className="px-5 py-4">Expires</th>
                        <th scope="col" className="px-5 py-4">Actions</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100">
                      {invitations.items.map(invitation => (
                        <tr key={invitation.id}>
                          <td className="px-5 py-4 font-medium text-slate-900">
                            {invitation.email}
                          </td>

                          <td className="whitespace-nowrap px-5 py-4 text-slate-600">
                            {roleLabels[invitation.role]}
                          </td>

                          <td className="px-5 py-4">
                            <span className={`rounded-lg px-3 py-1.5 text-xs font-medium ${statusStyles[invitation.status]}`}>
                              {invitation.status}
                            </span>
                          </td>

                          <td className="whitespace-nowrap px-5 py-4 text-slate-500">
                            {formatDate(invitation.expiresAt)}
                          </td>

                          <td className="px-5 py-4">
                            {invitation.status === 'PENDING' ? (
                              <button
                                type="button"
                                className={secondary}
                                disabled={busy}
                                onClick={() => {
                                  void handleCancel(invitation)
                                }}
                              >
                                Cancel invitation
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">
                                No action
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {invitations && (
                <Pagination
                  page={invitationPage}
                  totalPages={invitations.pagination.totalPages}
                  disabled={busy || loadingInvitations}
                  onChange={setInvitationPage}
                />
              )}
            </>
          )}
        </section>
      )}
    </div>
  )
}
