import { useEffect, useState, type FormEvent } from 'react'
import { Activity as Pulse, ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, CirclePlus, History,
  Mail, Pencil, RefreshCw, ShieldCheck, SlidersHorizontal, Trash2, Users } from 'lucide-react'
import { entities, labels, readActivity, verbs, type Action, type Activity, type ActivityPage } from '../api/activity'
import { ApiError } from '../api/client'
import { useAuth } from '../hooks/useAuth'
import { useWorkspace } from '../hooks/useWorkspace'

const blank = { search: '', entity: '', action: '', actor: '', start: '', end: '', limit: '20' }
const input = 'mt-1 block min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900'
const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium hover:bg-slate-50 disabled:opacity-40'
const icons = { CREATED: CirclePlus, UPDATED: Pencil, DELETED: Trash2, STATUS_CHANGED: ArrowRight,
  CONVERTED: Check, ASSIGNMENTS_CHANGED: Users, RENAMED: Pencil, INVITED: Mail,
  CANCELLED: Trash2, ACCEPTED: Check, ROLE_CHANGED: ShieldCheck, REMOVED: Trash2 }
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
function timeAgo(ms: number) {
  const minutes = Math.round((ms - Date.now()) / 60000)
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute')
  if (Math.abs(minutes) < 1440) return relative.format(Math.round(minutes / 60), 'hour')
  return relative.format(Math.round(minutes / 1440), 'day')
}
function words(value: string) {
  return value.toLowerCase().replaceAll('_', ' ')
}
function EventRow({ event }: { event: Activity }) {
  const Icon = icons[event.action]
  const m = event.metadata
  const tone = ['REMOVED','DELETED','CANCELLED'].includes(event.action) ? 'bg-rose-50 text-rose-700'
    : ['CREATED','ACCEPTED','CONVERTED'].includes(event.action) ? 'bg-emerald-50 text-emerald-700' : 'bg-indigo-50 text-indigo-700'
  const date = new Date(event.createdAt)
  return <li className="relative flex gap-3 border-b border-slate-100 px-4 py-4 last:border-0 sm:px-6">
    <span className={'z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-4 ring-white ' + tone}><Icon size={17} aria-hidden /></span>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold text-slate-900">{labels[event.entity]} · {verbs[event.action]}</h3>
        <time dateTime={event.createdAt} className="text-xs text-slate-600">{timeAgo(date.getTime())} · {timeFormat.format(date)}</time>
      </div>
      <p className="mt-1 break-words text-sm text-slate-600">{event.actor.self ? 'You' : 'Member ' + event.actor.id?.slice(0, 8)}
        {event.actor.role && ' · ' + words(event.actor.role)} · <span className="font-mono">#{event.entityId.slice(0, 8)}</span></p>
      {event.actor.id && <details className="mt-1 text-xs text-slate-500"><summary className="cursor-pointer">Actor ID</summary><code className="break-all">{event.actor.id}</code></details>}
      {m.from && m.to && <p className="mt-2 flex items-center gap-2 text-sm"><span className="rounded bg-slate-100 px-2">{words(m.from)}</span><span aria-label="changed to">→</span><span className="rounded bg-indigo-50 px-2 text-indigo-800">{words(m.to)}</span></p>}
      {m.added !== undefined && <p className="mt-2 text-sm text-slate-700">{m.added} added · {m.removed} removed</p>}
      {m.status && <p className="mt-1 text-sm text-slate-600">Status · {words(m.status)}</p>}
      {m.role && <p className="mt-1 text-sm text-slate-600">Role · {words(m.role)}</p>}
      {!!m.fields?.length && <p className="mt-1 text-sm text-slate-600">Fields · {m.fields.join(', ')}</p>}
    </div>
  </li>
}

function Results({ token, workspace, query, navigate }: {
  token: string; workspace: string; query: string; navigate: (page: number, snapshot: string) => void
}) {
  const { logout } = useAuth()
  const [data, setData] = useState<ActivityPage | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let current: AbortController | undefined
    async function load() {
      if (document.hidden) return
      current?.abort()
      const controller = new AbortController()
      current = controller
      try {
        const response = await readActivity(token, workspace, query, controller.signal)
        if (!controller.signal.aborted) { setData(response.data); setError('') }
      } catch (e) {
        if (controller.signal.aborted) return
        setData(null)
        setError(e instanceof Error ? e.message : 'Unable to load activity.')
        if (e instanceof ApiError && e.status === 401) logout()
      }
    }
    const timer = window.setTimeout(load, 0)
    const interval = window.setInterval(load, 30000)
    function visibility() {
      if (document.hidden) { current?.abort(); setData(null) } else void load()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('focus', load)
    return () => {
      current?.abort(); window.clearTimeout(timer); window.clearInterval(interval)
      document.removeEventListener('visibilitychange', visibility); window.removeEventListener('focus', load)
    }
  }, [token, workspace, query, retry, logout])

  if (error) return <div role="alert" className="rounded-xl border border-rose-200 bg-white p-6">
    <p>{error}</p><button className={button + ' mt-3'} onClick={() => { setError(''); setRetry(n => n+1) }}>Retry</button></div>
  if (!data) return <div role="status" className="space-y-4 rounded-xl border bg-white p-6"><span className="sr-only">Loading activity</span>
    {[0,1,2].map(i => <div key={i} className="h-12 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />)}</div>
  const pages = Math.max(1, Math.ceil(data.total/data.limit))
  return <section aria-label="Activity results" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
    <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3 text-sm font-medium text-slate-700"><Pulse size={17} />
      <span role="status">{data.total} {data.total === 1 ? 'event' : 'events'}</span></div>
    {data.items.length ? <ol className="relative before:absolute before:inset-y-0 before:left-[33px] before:w-px before:bg-slate-200 sm:before:left-[41px]">{data.items.map(event => <EventRow key={event.id} event={event} />)}</ol>
      : <div className="px-5 py-12 text-center text-slate-600"><CalendarDays className="mx-auto mb-3" /><h3 className="font-semibold">No activity found</h3><p className="mt-1 text-sm">Refresh the timeline or adjust your filters.</p></div>}
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3">
      <span className="text-sm text-slate-600">Page {data.page} of {Math.max(pages, data.page)}</span>
      <div className="flex gap-2"><button className={button} disabled={data.page<=1} onClick={() => navigate(data.page-1,data.snapshot ?? '')}><ChevronLeft size={15}/>Previous</button>
        <button className={button} disabled={data.page>=pages || !data.snapshot} onClick={() => navigate(data.page+1,data.snapshot!)}>Next<ChevronRight size={15}/></button></div>
    </div>
  </section>
}

export default function ActivityHistory() {
  const { token } = useAuth()
  const { activeWorkspace } = useWorkspace()
  const [draft, setDraft] = useState(blank)
  const [filters, setFilters] = useState(blank)
  const [paging, setPaging] = useState({page: 1,snapshot: ''})
  const [refresh, setRefresh] = useState(0)
  if (!activeWorkspace || !token) return null
  const admin = activeWorkspace.role === 'ADMIN'
  const employee = activeWorkspace.role === 'USER'
  const options = admin ? entities : employee ? ['Task'] as const : ['Lead','Client','Project','Task'] as const
  const actions: Action[] = admin ? Object.keys(verbs) as Action[] : employee ? ['UPDATED','STATUS_CHANGED'] : ['CREATED','UPDATED','STATUS_CHANGED','CONVERTED','ASSIGNMENTS_CHANGED']
  function change(key: keyof typeof blank, value: string) { setDraft(prev => ({ ...prev, [key]: value })) }
  function firstPage() { setPaging({page: 1,snapshot: ''}) }
  function apply(e: FormEvent) { e.preventDefault(); setFilters(draft); firstPage() }
  const params = new URLSearchParams()
  for (const [key,value] of Object.entries(filters)) if (value && (key !== 'actor' || admin)) params.set(key,value)
  params.set('page',String(paging.page))
  if (paging.snapshot) params.set('snapshot',paging.snapshot)
  const query = params.toString()
  return <div className="mx-auto max-w-5xl space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-4"><div className="flex items-center gap-3"><span className="rounded-xl bg-indigo-100 p-3 text-indigo-700"><History /></span>
      <div><h1 className="text-2xl font-bold tracking-tight text-slate-900">Activity History</h1><p className="break-all text-sm text-slate-600">{activeWorkspace.name}</p></div></div>
      <button className={button} onClick={() => { firstPage(); setRefresh(n => n+1) }}><RefreshCw size={16}/>Refresh</button></header>
    <form onSubmit={apply} className="rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><SlidersHorizontal size={16}/>Filter activity</h2>
      <div className="grid gap-3 text-sm font-medium text-slate-700 sm:grid-cols-2 lg:grid-cols-3">
        <label>Resource ID<input className={input} value={draft.search} placeholder="ID or first 4–8 hex digits" maxLength={36} pattern="([A-Fa-f0-9]{4,8}|[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{12})" onChange={e => change('search',e.target.value.trim())}/></label>
        <label>Entity type<select className={input} value={draft.entity} onChange={e => change('entity',e.target.value)}><option value="">All entities</option>{options.map(x => <option key={x} value={x}>{labels[x]}</option>)}</select></label>
        <label>Action<select className={input} value={draft.action} onChange={e => change('action',e.target.value)}><option value="">All actions</option>{actions.map(x => <option key={x} value={x}>{verbs[x]}</option>)}</select></label>
        <label>Start date (UTC)<input className={input} type="date" value={draft.start} max={draft.end || undefined} onChange={e => change('start',e.target.value)}/></label>
        <label>End date (UTC)<input className={input} type="date" value={draft.end} min={draft.start || undefined} onChange={e => change('end',e.target.value)}/></label>
        {admin && <label>Actor ID<input className={input} placeholder="User UUID" value={draft.actor} maxLength={36} onChange={e => change('actor',e.target.value.trim())}/></label>}
        <label>Events per page<select className={input} value={draft.limit} onChange={e => change('limit',e.target.value)}>{[5,10,20,50].map(n => <option key={n}>{n}</option>)}</select></label>
      </div>
      <div className="mt-4 flex gap-2"><button className="min-h-10 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700">Apply filters</button>
        <button type="button" className={button} onClick={() => {setDraft(blank);setFilters(blank);firstPage()}}>Reset</button></div>
    </form>
    <Results key={activeWorkspace.id+activeWorkspace.role+query+refresh} workspace={activeWorkspace.id} token={token} query={query}
      navigate={(page,snapshot) => setPaging(snapshot ? {page,snapshot} : {page:1,snapshot:''})}/>
  </div>
}
