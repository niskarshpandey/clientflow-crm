import { Bell, ClipboardList, FolderKanban, ShieldCheck, Users } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { workspaceRequest } from '../../api/client'
import { useAuth } from '../../hooks/useAuth'
import { useWorkspaceId } from '../../hooks/useWorkspace'

const titles = {
  TASK_DUE: 'Task due soon', PROJECT_DUE: 'Project due soon',
  TASK_OVERDUE: 'Task overdue', PROJECT_OVERDUE: 'Project overdue',
  TASK_ASSIGNED: 'Task assigned to you', PROJECT_ASSIGNED: 'Project assigned to you',
  TASK_STATUS: 'Task status changed', PROJECT_STATUS: 'Project status changed',
  ROLE_CHANGED: 'Your workspace role changed', MEMBER_REMOVED: 'A team member was removed',
  INVITATION_ACCEPTED: 'A teammate accepted an invitation', WORKSPACE_RENAMED: 'Workspace renamed'
}
interface Notice {
  id: string
  type: keyof typeof titles
  createdAt: string
  reminderDay: string | null
  readAt: string | null
  priority: 'NORMAL' | 'HIGH'
  projectId: string | null
  taskId: string | null
}
interface Page { items: Notice[]; total: number; unreadCount: number }
const changed = 'clientflow-inbox-changed'
const button = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-50 hover:bg-slate-50'

function useAlerts(query: string) {
  const workspace = useWorkspaceId()
  const { token } = useAuth()
  const [data, setData] = useState<Page>()
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const alive = useRef(false)
  useEffect(() => {
    alive.current = true
    let controller: AbortController | undefined
    async function load() {
      controller?.abort()
      if (document.hidden || !token) {
        setData(undefined)
        return
      }
      const current = new AbortController()
      controller = current
      try {
        const result = await workspaceRequest<{ data: Page }>(workspace, '/notifications' + query,
          { signal: current.signal }, token)
        if (!current.signal.aborted) {
          setData(result.data)
          setError(false)
        }
      } catch {
        if (!current.signal.aborted) {
          setData(undefined)
          setError(true)
        }
      }
    }
    const timer = window.setTimeout(load, 0)
    const interval = window.setInterval(load, 45000)
    document.addEventListener('visibilitychange', load)
    window.addEventListener('focus', load)
    window.addEventListener(changed, load)
    return () => {
      alive.current = false
      controller?.abort()
      clearTimeout(timer)
      clearInterval(interval)
      document.removeEventListener('visibilitychange', load)
      window.removeEventListener('focus', load)
      window.removeEventListener(changed, load)
    }
  }, [query, retry, token, workspace])

  async function mark(item?: Notice, read = true) {
    if (!token || busy) return false
    setBusy(true)
    try {
      await workspaceRequest(workspace, '/notifications/' + (item ? item.id + '/read' : 'read-all'),
        { method: 'PATCH', body: JSON.stringify(item ? { read } : {}) }, token)
      window.dispatchEvent(new Event(changed))
      return alive.current
    } catch {
      setData(undefined)
      setError(true)
      return false
    } finally { setBusy(false) }
  }
  return { data, error, busy, mark, refresh: () => { setError(false); setRetry(n => n + 1) } }
}

export function NoticeList({ page = 1, unread = false, move, close }: {
  page?: number; unread?: boolean; move?: (page: number) => void; close?: () => void
}) {
  const workspace = useWorkspaceId()
  const navigate = useNavigate()
  const limit = move ? 10 : 5
  const { data, error, busy, mark, refresh } = useAlerts(`?limit=${limit}&page=${page}&unread=${unread}`)
  async function open(item: Notice) {
    if (!await mark(item)) return
    close?.()
    const path = item.projectId ? '/projects' : '/tasks'
    navigate(item.taskId || item.projectId
      ? path + '?view=' + (item.taskId ?? item.projectId) + '&workspace=' + workspace
      : '/workspaces')
  }
  if (error) return <div role="alert" className="p-4">Unable to load notifications. <button className={button} onClick={refresh}>Retry</button></div>
  if (!data) return <p role="status" className="p-4">Loading notifications…</p>
  return <div className="text-sm text-slate-700">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-3">
      <span role="status">{data.unreadCount} unread</span>
      <button onClick={refresh} className={button}>Refresh inbox</button>
      <button disabled={busy || !data.unreadCount} className="font-medium text-blue-700 disabled:text-slate-400" onClick={() => void mark()}>Mark all as read</button>
    </div>
    {!data.items.length && <p className="p-6 text-center">{unread ? 'No unread notifications' : 'No notifications here'}</p>}
    <ul className="divide-y divide-slate-100">{data.items.map(item => {
      const Icon = item.taskId ? ClipboardList : item.projectId ? FolderKanban : item.type === 'ROLE_CHANGED' ? ShieldCheck : Users
      return <li key={item.id} className={'flex flex-wrap items-center gap-3 p-4 ' + (item.readAt ? '' : 'bg-blue-50')}>
        <Icon aria-hidden size={19} className="text-blue-700" />
        <button className="min-w-36 flex-1 text-left hover:underline" disabled={busy} onClick={() => void open(item)}>
          <span className={item.readAt ? '' : 'font-semibold'}>{titles[item.type]}</span>
          <span className="mt-1 block text-xs text-slate-600">{(item.projectId || item.taskId) && '#' + (item.projectId ?? item.taskId)?.slice(0,8) + ' · '}
            {new Date(item.createdAt).toLocaleString()}</span>
          {item.reminderDay && <span className="block text-xs">Due {item.reminderDay.slice(0, 10)} UTC</span>}
          {item.priority === 'HIGH' && <span className="text-xs font-medium text-amber-800">High priority</span>}
        </button>
        <button className="py-2 text-xs font-medium text-blue-700" disabled={busy} onClick={() => void mark(item, !item.readAt)}>
          {item.readAt ? 'Mark unread' : 'Mark read'}
        </button>
      </li>
    })}</ul>
    {move && <div className="flex items-center justify-between border-t p-3">
      <button className={button} disabled={page === 1} onClick={() => move(page - 1)}>Previous</button>
      <span>Page {page} · {data.total} alerts</span>
      <button className={button} disabled={page * limit >= data.total} onClick={() => move(page + 1)}>Next</button>
    </div>}
  </div>
}

export default function Notifications() {
  const [open, setOpen] = useState(false)
  const { data, error } = useAlerts('/unread-count')
  const trigger = useRef<HTMLButtonElement>(null)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    root.current?.querySelector<HTMLAnchorElement>('a')?.focus()
    function dismiss(e: PointerEvent) {
      if (e.target instanceof Node && !root.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])
  return <div ref={root} className="relative" onKeyDown={e => {
    if (e.key === 'Escape') { setOpen(false); trigger.current?.focus() }
  }}>
    <button ref={trigger} aria-label="Notifications" aria-haspopup="dialog" aria-expanded={open} className="relative rounded-lg p-2 hover:bg-slate-100"
      onClick={() => setOpen(!open)}><Bell size={20}/>
      {error ? <span className="text-red-700">!</span> : !!data?.unreadCount &&
        <span className="absolute -right-1 -top-1 rounded-full bg-blue-700 px-1.5 text-xs text-white">{data.unreadCount}</span>}
    </button>
    {open && <div role="dialog" aria-label="Workspace notifications" className="fixed inset-x-2 top-16 z-50 max-h-[78dvh] overflow-auto rounded-xl border border-slate-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-96">
      <section aria-label="Recent notifications">
      <h2 className="px-4 pt-4 font-semibold">Notifications</h2>
      <NoticeList close={() => setOpen(false)} />
      <Link className="block border-t p-4 text-center text-sm font-medium text-blue-700" to="/notifications" onClick={() => setOpen(false)}>View all notifications</Link>
      </section>
    </div>}
  </div>
}
