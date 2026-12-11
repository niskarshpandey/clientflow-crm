import { Suspense, useEffect, useRef, useState } from 'react'
import Notifications from './Notifications'
import GlobalSearch from './GlobalSearch'
import { Outlet, useNavigate } from 'react-router-dom'
import { LogOut, Menu } from 'lucide-react'
import Sidebar from './Sidebar'
import { useAuth } from '../../hooks/useAuth'
import { useWorkspace } from '../../hooks/useWorkspace'

export default function DashboardLayout() {
  const { user, logout } = useAuth()

  const {
    activeWorkspace,
    isLoading,
    isSwitching,
    error,
    refreshWorkspaces,
  } = useWorkspace()

  const workspaceReady = Boolean(
    activeWorkspace && !isLoading && !isSwitching
  )
  const navigate = useNavigate()

  const [menuOpen, setMenuOpen] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  const initials = user?.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part.charAt(0).toUpperCase())
    .join('') || 'CF'

  function handleLogout() {
    logout()
    navigate('/login', { replace: true })
  }

  function openMenu() {
    const dialog = dialogRef.current

    if (dialog && !dialog.open) {
      dialog.showModal()
      setMenuOpen(true)
    }
  }

  function closeMenu() {
    dialogRef.current?.close()
  }

  function handleMenuClosed() {
    setMenuOpen(false)
    menuButtonRef.current?.focus()
  }

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)')

    function handleResize(event: MediaQueryListEvent) {
      if (event.matches) {
        dialogRef.current?.close()
      }
    }

    media.addEventListener('change', handleResize)

    return () => {
      media.removeEventListener('change', handleResize)
    }
  }, [])

  useEffect(() => {
    if (!menuOpen) return

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [menuOpen])

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      <div className="hidden shrink-0 lg:block">
        <Sidebar />
      </div>

      <dialog
        ref={dialogRef}
        id="mobile-navigation"
        aria-label="Mobile navigation"
        onClose={handleMenuClosed}
        onClick={event => {
          if (event.target === event.currentTarget) {
            closeMenu()
          }
        }}
        className="fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-dvh w-64 max-w-[85vw] overflow-hidden border-0 bg-white p-0 shadow-2xl backdrop:bg-slate-950/50"
      >
        <div className="h-full">
          <Sidebar mobile onClose={closeMenu} />
        </div>
      </dialog>

      <div className="min-w-0 flex-1">
        <header className="flex min-h-16 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-3 sm:min-h-20 sm:gap-3 sm:px-6">

          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={openMenu}
              aria-label="Open navigation"
              aria-controls="mobile-navigation"
              aria-expanded={menuOpen}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              <Menu size={22} />
            </button>

            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-900 sm:text-lg">
                <span className="sm:hidden">ClientFlow</span>
                <span className="hidden sm:inline">
                  Workspace Overview
                </span>
              </h2>

              <p className="hidden text-xs text-slate-500 sm:block">
                Manage your business in one place
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-4">
            {workspaceReady && activeWorkspace && (
              <>
                <GlobalSearch key={`search-${activeWorkspace.id}:${activeWorkspace.role}`} />
                <Notifications key={`notifications-${activeWorkspace.id}:${activeWorkspace.role}`} />
              </>
            )}

            <div className="hidden h-8 w-px bg-slate-200 sm:block" />

            <div className="hidden items-center gap-3 sm:flex">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-700">
                {initials}
              </div>

              <div className="hidden max-w-40 xl:block">
                <p className="truncate text-sm font-semibold text-slate-900">
                  {user?.name}
                </p>

                <p className="truncate text-xs text-slate-500">
                  {user?.email}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
              className="flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-sm font-medium text-slate-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 sm:px-3"
            >
              <LogOut size={17} />
              <span className="hidden lg:inline">Logout</span>
            </button>
          </div>
        </header>

        <main className="min-w-0 p-3 sm:p-6 lg:p-8">
          {workspaceReady && activeWorkspace ? (
            <Suspense key={`${activeWorkspace.id}:${activeWorkspace.role}`} fallback={
              <div role="status" className="space-y-4 rounded-xl bg-white p-6">
                <span className="sr-only">Loading page…</span>
                {[1, 2, 3].map(n => <div key={n} className="h-12 rounded-lg bg-slate-100 motion-safe:animate-pulse" />)}
              </div>
            }>
              <Outlet />
            </Suspense>
          ) : (
            <section
              aria-busy={isLoading || isSwitching}
              className="rounded-xl border border-slate-200 bg-white p-8 text-center"
            >
              {isLoading || isSwitching ? (
                <p role="status" className="text-sm text-slate-500">
                  {isSwitching
                    ? 'Switching workspace...'
                    : 'Loading workspace...'}
                </p>
              ) : (
                <>
                  <p role="alert" className="text-sm text-red-600">
                    {error || 'No active workspace available.'}
                  </p>

                  <button
                    type="button"
                    onClick={refreshWorkspaces}
                    className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white"
                  >
                    Try again
                  </button>
                </>
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  )
}
