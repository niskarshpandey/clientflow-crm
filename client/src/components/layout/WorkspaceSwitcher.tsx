import { useId } from 'react'
import {
  Building2,
  Loader2,
  RefreshCw,
} from 'lucide-react'
import { useWorkspace } from '../../hooks/useWorkspace'

export default function WorkspaceSwitcher() {
  const selectId = useId()

  const {
    workspaces,
    activeWorkspace,
    isLoading,
    isSwitching,
    isMutating,
    error,
    switchWorkspace,
    refreshWorkspaces,
  } = useWorkspace()

  return (
    <section
      aria-label="Workspace selection"
      className="mb-5 min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3"
    >
      <div className="mb-3 flex items-center gap-2">
        <div className="shrink-0 rounded-lg bg-indigo-100 p-2 text-indigo-700">
          <Building2 size={18} />
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Workspace
          </p>

          <p
            className="truncate text-sm font-semibold text-slate-900"
            title={activeWorkspace?.name}
          >
            {activeWorkspace?.name ?? 'Select workspace'}
          </p>
        </div>
      </div>

      {isLoading ? (
        <div
          role="status"
          className="flex items-center gap-2 text-xs text-slate-500"
        >
          <Loader2 size={15} className="animate-spin" />
          Loading workspaces...
        </div>
      ) : (
        <>
          <label
            htmlFor={selectId}
            className="sr-only"
          >
            Switch workspace
          </label>

          <select
            id={selectId}
            value={activeWorkspace?.id ?? ''}
            disabled={isMutating || isSwitching || workspaces.length === 0}
            onChange={event => {
              void switchWorkspace(event.target.value)
            }}
            className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:opacity-60"
          >
            {!activeWorkspace && (
              <option value="" disabled>
                Select workspace
              </option>
            )}

            {workspaces.map(workspace => (
              <option
                key={workspace.id}
                value={workspace.id}
              >
                {workspace.name}
              </option>
            ))}
          </select>

          {activeWorkspace && (
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="rounded-md bg-indigo-100 px-2 py-1 text-[10px] font-semibold text-indigo-700">
                {activeWorkspace.role.replaceAll('_', ' ')}
              </span>

              <button
                type="button"
                title="Refresh workspaces"
                aria-label="Refresh workspaces"
                disabled={isMutating || isSwitching}
                onClick={refreshWorkspaces}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200 disabled:opacity-50"
              >
                <RefreshCw size={14} />
              </button>
            </div>
          )}
        </>
      )}

      {isMutating && (
        <div
          role="status"
          className="mt-2 flex items-center gap-2 text-xs text-indigo-600"
        >
          <Loader2 size={14} className="animate-spin" />
          Saving workspace...
        </div>
      )}

      {isSwitching && (
        <div
          role="status"
          className="mt-2 flex items-center gap-2 text-xs text-indigo-600"
        >
          <Loader2 size={14} className="animate-spin" />
          Switching workspace...
        </div>
      )}

      {error && (
        <div className="mt-2">
          <p role="alert" className="text-xs text-red-600">
            {error}
          </p>

          <button
            type="button"
            disabled={isMutating}
            onClick={refreshWorkspaces}
            className="mt-2 text-xs font-semibold text-indigo-600 hover:underline disabled:opacity-50"
          >
            Try again
          </button>
        </div>
      )}
    </section>
  )
}
