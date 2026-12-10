import { useEffect, useState } from 'react'
import { ApiError } from '../../api/client'
import { Users, Search, Save, RefreshCw } from 'lucide-react'

import {
  getResourceAssignments,
  replaceResourceAssignments
} from '../../api/assignments'

import {
  teamApi,
  type TeamMember
} from '../../api/team.api'

import type {
  AssignmentResource,
  AssignmentRole,
  ResourceAssignment
} from '../../types/assignment'

import {
  canAssignMember,
  getAssignmentPermissions
} from '../../utils/assignmentPermissions'

interface AssignmentPanelProps {
  workspaceId: string
  resource: AssignmentResource
  resourceId: string
  token: string
  role: AssignmentRole
  onSaved?: () => void
}

async function loadMembers(
  token: string,
  workspaceId: string
): Promise<TeamMember[]> {
  const members = new Map<string, TeamMember>()

  let page = 1

  while (true) {
    const response = await teamApi.listMembers(
      token,
      workspaceId,
      page,
      100
    )

    for (const member of response.data.items) {
      members.set(member.id, member)
    }

    if (page >= response.data.pagination.totalPages) {
      break
    }

    page++
  }

  return Array.from(members.values())
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'Something went wrong. Please try again.'
}

function AssignmentEditor({
  workspaceId,
  resource,
  resourceId,
  token,
  role,
  onSaved
}: AssignmentPanelProps) {
  const [members, setMembers] = useState<TeamMember[]>([])
  const [assignments, setAssignments] =
    useState<ResourceAssignment[]>([])

  const [selected, setSelected] = useState<string[]>([])
  const [original, setOriginal] = useState<string[]>([])
  const [revision, setRevision] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let cancelled = false

    async function load() {
      setLoading(true)
      setReady(false)
      setError('')
      setSuccess('')

      try {
        const [currentAssignments, currentMembers] =
          await Promise.all([
            getResourceAssignments(
              workspaceId,
              resource,
              resourceId,
              token
            ),
            loadMembers(token, workspaceId)
          ])

        if (cancelled) return

        const ids = currentAssignments.data
          .filter(item => canAssignMember(role, item.member.role))
          .map(item => item.memberId)

        setAssignments(currentAssignments.data)
        setRevision(currentAssignments.revision)
        setMembers(currentMembers)
        setSelected(ids)
        setOriginal(ids)
        setReady(true)
      } catch (error) {
        if (!cancelled) {
          setError(errorMessage(error))
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [workspaceId, resource, resourceId, token, role, reload])

  const dirty =
    JSON.stringify([...selected].sort()) !==
    JSON.stringify([...original].sort())

  const lockedAssignments = assignments.filter(
    item => !canAssignMember(role, item.member.role)
  )

  const filteredMembers = members.filter(member => {
    if (!canAssignMember(role, member.role)) {
      return false
    }

    const query = search.trim().toLowerCase()

    return (
      member.user.name.toLowerCase().includes(query) ||
      member.user.email.toLowerCase().includes(query)
    )
  })

  function toggleMember(memberId: string) {
    if (!ready || saving) return

    setSuccess('')
    setError('')

    setSelected(previous => {
      if (previous.includes(memberId)) {
        return previous.filter(id => id !== memberId)
      }

      if (previous.length >= 100) {
        return previous
      }

      return [...previous, memberId]
    })
  }

  async function saveAssignments() {
    if (!ready || !dirty || saving) return

    setSaving(true)
    setError('')
    setSuccess('')

    try {
      const updated = await replaceResourceAssignments(
        workspaceId,
        resource,
        resourceId,
        { memberIds: selected, expectedRevision: revision },
        token
      )

      const ids = updated.data
        .filter(item => canAssignMember(role, item.member.role))
        .map(item => item.memberId)

      setAssignments(updated.data)
      setRevision(updated.revision)
      setSelected(ids)
      setOriginal(ids)
      setSuccess('Assignments updated successfully.')

      onSaved?.()
    } catch (error) {
      if (error instanceof ApiError && error.code === 'ASSIGNMENT_REVISION_CONFLICT') {
        setReady(false)
      }
      setError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Users className="h-5 w-5 text-blue-600" />

          <div>
            <h3 className="font-semibold text-slate-900">
              Employee assignments
            </h3>

            <p className="text-sm text-slate-500">
              Manage access to this {resource}.
            </p>
          </div>
        </div>

        <button
          type="button"
          aria-label="Refresh assignments"
          disabled={loading || saving}
          onClick={() => {
            if (dirty && !window.confirm('Discard unsaved changes?')) {
              return
            }

            setReload(value => value + 1)
          }}
          className="rounded-lg border p-2 disabled:opacity-50"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {success && (
        <div
          role="status"
          className="rounded-lg bg-green-50 p-3 text-sm text-green-700"
        >
          {success}
        </div>
      )}

      {loading && (
        <p role="status" className="py-4 text-sm text-slate-500">
          Loading employees and assignments...
        </p>
      )}

      {!loading && ready && (
        <>
          {lockedAssignments.length > 0 && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-3">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Protected assignments
              </p>

              {lockedAssignments.map(item => (
                <div
                  key={item.id}
                  className="flex items-center justify-between text-sm"
                >
                  <span>{item.member.user.name}</span>

                  <span className="text-xs text-slate-500">
                    {item.member.role}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />

            <input
              type="search"
              aria-label="Search employees"
              placeholder="Search employees..."
              value={search}
              onChange={event => setSearch(event.target.value)}
              className="w-full rounded-lg border border-slate-200 py-2.5 pl-9 pr-3 text-sm"
            />
          </div>

          <div className="max-h-72 space-y-2 overflow-y-auto">
            {filteredMembers.length === 0 && (
              <p className="py-4 text-center text-sm text-slate-500">
                No eligible employees found.
              </p>
            )}

            {filteredMembers.map(member => {
              const checked = selected.includes(member.id)

              return (
                <label
                  key={member.id}
                  className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={
                      saving ||
                      (!checked && selected.length >= 100)
                    }
                    onChange={() => toggleMember(member.id)}
                    className="h-4 w-4 accent-blue-600"
                  />

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {member.user.name}
                    </p>

                    <p className="truncate text-xs text-slate-500">
                      {member.user.email}
                    </p>
                  </div>

                  <span className="text-xs text-slate-500">
                    {member.role === 'USER'
                      ? 'Employee'
                      : member.role === 'SUB_ADMIN'
                        ? 'Sub Admin'
                        : 'Admin'}
                  </span>
                </label>
              )
            })}
          </div>

          <div className="flex items-center justify-between gap-3 border-t pt-4">
            <p className="text-sm text-slate-500">
              {selected.length} selected
              {lockedAssignments.length > 0 &&
                ` + ${lockedAssignments.length} protected`}
            </p>

            <button
              type="button"
              disabled={!dirty || saving}
              onClick={() => void saveAssignments()}
              className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              <Save className="h-4 w-4" />

              {saving ? 'Saving...' : 'Save assignments'}
            </button>
          </div>
        </>
      )}
    </section>
  )
}

export default function AssignmentPanel(
  props: AssignmentPanelProps
) {
  const permissions = getAssignmentPermissions(props.role)

  if (!permissions.canManageAssignments) {
    return null
  }

  return (
    <AssignmentEditor
      key={`${props.workspaceId}:${props.resource}:${props.resourceId}:${props.role}`}
      {...props}
    />
  )
}
