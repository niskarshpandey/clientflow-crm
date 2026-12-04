import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Building2,
  Plus,
  Pencil,
  CheckCircle2,
  ArrowRight,
  UserRound,
  RefreshCw,
  Loader2,
} from 'lucide-react'
import { workspaceApi } from '../api/workspace.api'
import type { Workspace } from '../api/workspace.api'
import { ApiError } from '../api/client'
import { useAuth } from '../hooks/useAuth'
import { useWorkspace } from '../hooks/useWorkspace'

type Editor =
  | { mode: 'create' }
  | { mode: 'rename'; workspace: Workspace }

const roleLabels = {
  ADMIN: 'Administrator',
  SUB_ADMIN: 'Sub Administrator',
  USER: 'Member',
} as const

function validateName(value: string): string {
  const name = value.trim()

  if (name.length < 2) {
    return 'Workspace name must contain at least 2 characters.'
  }

  if (name.length > 100) {
    return 'Workspace name cannot exceed 100 characters.'
  }

  if (!/\p{L}/u.test(name)) {
    return 'Workspace name must contain a letter.'
  }

  if (/[\p{Cc}\p{Cf}]/u.test(name)) {
    return 'Workspace name contains invalid characters.'
  }

  return ''
}

export default function Workspaces() {
  const { token, logout } = useAuth()

  const {
    workspaces,
    activeWorkspace,
    isLoading,
    isSwitching,
    isMutating,
    beginWorkspaceMutation,
    endWorkspaceMutation,
    error: workspaceError,
    switchWorkspace,
    refreshWorkspaces,
  } = useWorkspace()

  const [editor, setEditor] = useState<Editor | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const savingRef = useRef(false)

  const busy = isSaving || isLoading || isSwitching || isMutating

  function openCreate() {
    if (busy) return

    setName('')
    setError('')
    setEditor({ mode: 'create' })
  }

  function openRename(workspace: Workspace) {
    if (busy || workspace.role !== 'ADMIN') return

    setName(workspace.name)
    setError('')
    setEditor({ mode: 'rename', workspace })
  }

  function closeEditor() {
    if (savingRef.current) return

    setEditor(null)
    setName('')
    setError('')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!editor || !token || busy || savingRef.current) return

    const validationError = validateName(name)

    if (validationError) {
      setError(validationError)
      return
    }

    if (
      editor.mode === 'rename' &&
      editor.workspace.role !== 'ADMIN'
    ) {
      setError('You do not have permission to rename this workspace.')
      return
    }

    if (!beginWorkspaceMutation()) return

    let shouldRefresh = false

    savingRef.current = true
    setIsSaving(true)
    setError('')

    try {
      if (editor.mode === 'create') {
        await workspaceApi.create(token, name.trim())
      } else {
        await workspaceApi.rename(
          token,
          editor.workspace.id,
          name.trim()
        )
      }

      setEditor(null)
      setName('')

      shouldRefresh = true
    } catch (requestError) {
      if (
        requestError instanceof ApiError &&
        requestError.status === 401
      ) {
        logout()
        return
      }

      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to save workspace. Please try again.'
      )
    } finally {
      endWorkspaceMutation(shouldRefresh)
      savingRef.current = false
      setIsSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Workspaces
          </h1>

          <p className="mt-1 text-sm text-slate-500">
            Manage your personal and business workspaces.
          </p>
        </div>

        <button
          type="button"
          disabled={busy || Boolean(editor)}
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          <Plus size={18} />
          Create workspace
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Total workspaces</p>
          <p className="mt-2 text-3xl font-bold text-slate-900">
            {workspaces.length}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">Administrator access</p>
          <p className="mt-2 text-3xl font-bold text-slate-900">
            {workspaces.filter(item => item.role === 'ADMIN').length}
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-indigo-200 bg-indigo-50 p-5">
          <p className="text-sm text-indigo-600">Active workspace</p>
          <p className="mt-2 break-words text-lg font-bold text-indigo-900">
            {activeWorkspace?.name ?? 'None'}
          </p>
        </div>
      </div>

      {editor && (
        <section
          aria-labelledby="workspace-editor-title"
          className="rounded-2xl border border-indigo-200 bg-white p-5 sm:p-6"
        >
          <h2
            id="workspace-editor-title"
            className="text-lg font-semibold text-slate-900"
          >
            {editor.mode === 'create'
              ? 'Create a new workspace'
              : 'Rename workspace'}
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            {editor.mode === 'create'
              ? 'You will become the administrator of this workspace.'
              : 'Changing the name will not change its data or members.'}
          </p>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="workspace-name"
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Workspace name
              </label>

              <input
                id="workspace-name"
                value={name}
                onChange={event => {
                  setName(event.target.value)
                  setError('')
                }}
                disabled={busy}
                required
                maxLength={100}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'workspace-name-error' : undefined}
                placeholder="e.g. DevYantra"
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:opacity-50"
              />
            </div>

            {error && (
              <p
                id="workspace-name-error"
                role="alert"
                className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
              >
                {error}
              </p>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {isSaving && (
                  <Loader2 size={16} className="animate-spin" />
                )}

                {isSaving
                  ? 'Saving...'
                  : editor.mode === 'create'
                    ? 'Create workspace'
                    : 'Save changes'}
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={closeEditor}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {workspaceError && (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {workspaceError}
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-900">
          Your workspaces
        </h2>

        <button
          type="button"
          disabled={busy || Boolean(editor)}
          onClick={refreshWorkspaces}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {workspaces.map(workspace => {
          const isActive = activeWorkspace?.id === workspace.id
          const isPersonal = workspace.slug.startsWith('personal-')
          const Icon = isPersonal ? UserRound : Building2

          return (
            <article
              key={workspace.id}
              className={`min-w-0 rounded-2xl border bg-white p-5 ${
                isActive
                  ? 'border-indigo-400 ring-1 ring-indigo-100'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="shrink-0 rounded-xl bg-indigo-100 p-3 text-indigo-700">
                  <Icon size={22} />
                </div>

                <div className="min-w-0 flex-1">
                  <h3 className="break-words font-semibold text-slate-900">
                    {workspace.name}
                  </h3>

                  <p className="mt-1 text-xs text-slate-500">
                    {isPersonal
                      ? 'Personal workspace'
                      : 'Business workspace'}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
                  {roleLabels[workspace.role]}
                </span>

                {isActive && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700">
                    <CheckCircle2 size={13} />
                    Active
                  </span>
                )}
              </div>

              <p className="mt-4 text-xs text-slate-500">
                Created {new Date(workspace.createdAt).toLocaleDateString()}
              </p>

              <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  disabled={busy || isActive || Boolean(editor)}
                  onClick={() => {
                    void switchWorkspace(workspace.id)
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                >
                  {isActive ? 'Current workspace' : 'Switch workspace'}
                  {!isActive && <ArrowRight size={15} />}
                </button>

                {workspace.role === 'ADMIN' && (
                  <button
                    type="button"
                    disabled={busy || Boolean(editor)}
                    onClick={() => openRename(workspace)}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Pencil size={14} />
                    Rename
                  </button>
                )}
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}
