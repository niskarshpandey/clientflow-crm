import { useEffect, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, ClipboardList, FolderKanban } from 'lucide-react'
import { Link } from 'react-router-dom'
import { workspaceRequest } from '../api/client'
import { useAuth } from '../hooks/useAuth'
import { useWorkspaceId } from '../hooks/useWorkspace'

const groups = {
  overdue: 'Overdue', today: 'Due today', upcoming: 'Upcoming', completed: 'Completed', cancelled: 'Cancelled'
}
type Group = keyof typeof groups
interface Deadline {
  id: string
  kind: 'project' | 'task'
  title: string
  day: string
  group: Group
  priority: string
  status: string
}
interface CalendarData { items: Deadline[]; today: string; truncated: boolean }
const choices = {
  kind: ['project', 'task'],
  priority: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'],
  status: ['TO_DO', 'PLANNING', 'IN_PROGRESS', 'IN_REVIEW', 'ON_HOLD', 'COMPLETED', 'CANCELLED'],
  assigned: ['me']
}
const labels = { kind: 'Resource', priority: 'Priority', status: 'Status', assigned: 'Assignment' }
const blank = { kind: '', priority: '', status: '', assigned: '' }
const control = 'min-h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:border-blue-400'
const dateKey = (date: Date) => date.toISOString().slice(0, 10)
const plus = (date: Date, days: number) => new Date(date.getTime() + days * 86400000)
const pretty = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase().replaceAll('_', ' ')
const heading = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const full = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
type View = 'Month' | 'Week' | 'Agenda'

function DayList({ items }: { items: Deadline[] }) {
  const workspace = useWorkspaceId()
  if (!items.length) return <p className="p-5 text-sm text-slate-500">No deadlines in this selection.</p>
  return <ul className="divide-y divide-slate-100">{items.map(item => {
    const Icon = item.kind === 'task' ? ClipboardList : FolderKanban
    return <li key={item.kind + item.id}>
      <Link className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-slate-50"
        to={`/${item.kind}s?view=${item.id}&workspace=${workspace}`}>
        <Icon aria-hidden size={18} className={item.kind === 'task' ? 'text-blue-600' : 'text-violet-600'}/>
        <div className="min-w-32 flex-1 break-words">
          <p className="font-medium text-slate-900">{item.title}</p>
          <p className="text-xs text-slate-600">{pretty(item.kind)} · {full.format(new Date(item.day))} · {pretty(item.status)}</p>
        </div>
        <span className={'text-xs font-medium ' + (item.group === 'overdue' ? 'text-red-700' : 'text-slate-600')}>{groups[item.group]}</span>
        <span className={'rounded-md px-2 py-1 text-xs ' + (['URGENT','HIGH'].includes(item.priority) ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600')}>{pretty(item.priority)}</span>
      </Link>
    </li>
  })}</ul>
}

function Schedule({ query, view, days, selected, select }: {
  query: string; view: View; days: string[]; selected: string; select: (key: string) => void
}) {
  const workspace = useWorkspaceId()
  const { token } = useAuth()
  const [data, setData] = useState<CalendarData>()
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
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
        const result = await workspaceRequest<{ data: CalendarData }>(workspace, '/calendar?' + query, { signal: current.signal }, token)
        if (!current.signal.aborted) {
          setData(result.data)
          setError(false)
        }
      } catch {
        if (!current.signal.aborted) { setData(undefined); setError(true) }
      }
    }
    const start = setTimeout(load, 0)
    const interval = setInterval(load, 60000)
    window.addEventListener('focus', load)
    document.addEventListener('visibilitychange', load)
    return () => {
      controller?.abort()
      clearInterval(interval)
      clearTimeout(start)
      window.removeEventListener('focus', load)
      document.removeEventListener('visibilitychange', load)
    }
  }, [workspace, query, token, retry])
  if (error) return <div role="alert" className="p-5">Unable to load deadlines. <button className={control} onClick={() => { setError(false); setRetry(n => n + 1) }}>Retry</button></div>
  if (!data) return <p role="status" className="rounded-xl bg-white p-8 motion-safe:animate-pulse">Loading calendar…</p>
  return <>
    {data.truncated && <p role="status">Showing the first 500 deadlines. Narrow the filters or switch to Week.</p>}
    {view !== 'Agenda' && <section aria-label="Calendar grid" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="grid grid-cols-7 bg-slate-50">{weekdays.map(day => <span key={day} className="py-2 text-center text-xs font-medium text-slate-500">{day}</span>)}</div>
      <div className="grid grid-cols-7">{days.map(day => {
        const events = data.items.filter(item => item.day === day)
        return <button key={day} aria-label={day + ', ' + events.length + ' deadlines'} aria-pressed={selected === day}
          onClick={() => select(day)} className={'flex min-h-16 min-w-0 flex-col gap-1 border-t border-r border-slate-100 p-1 text-left aria-pressed:bg-blue-50 aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-blue-500 sm:min-h-28 sm:p-2 ' +
            (view === 'Month' && day.slice(0,7) !== selected.slice(0,7) ? 'bg-slate-50 text-slate-400' : '')}>
          <span className={'grid h-6 w-6 place-items-center rounded-full text-xs ' + (day === data.today ? 'bg-blue-700 text-white' : '')}>{Number(day.slice(-2))}</span>
          {events.slice(0,2).map(item => <span key={item.kind + item.id}
            className={'block h-2 w-2 truncate rounded-full text-xs sm:h-auto sm:w-full sm:rounded sm:px-1 ' +
              (item.kind === 'task' ? 'bg-blue-500 sm:bg-blue-100 sm:text-blue-900' : 'bg-violet-500 sm:bg-violet-100 sm:text-violet-900')}>
            <span className="hidden sm:inline">{item.group === 'overdue' && '⚠ '}{item.title}</span>
          </span>)}
          {events.length > 2 && <span className="text-xs">+{events.length - 2}</span>}
        </button>
      })}</div>
      <div className="flex gap-4 border-t border-slate-100 p-3 text-xs"><span className="text-blue-700">● Tasks</span><span className="text-violet-700">● Projects</span></div>
    </section>}
    {view !== 'Agenda' && <section className="rounded-xl border border-slate-200 bg-white">
      <h2 className="border-b border-slate-100 p-4 font-semibold">{full.format(new Date(selected))}</h2>
      <DayList items={data.items.filter(item => item.day === selected)}/>
    </section>}
    <section className="space-y-3" aria-label="Deadline overview">
      <h2 className="font-semibold">Deadlines in this range</h2>
      {!data.items.length && <p>No matching deadlines.</p>}
      {(Object.keys(groups) as Group[]).map(group => {
        const entries = data.items.filter(item => item.group === group)
        return entries.length > 0 && <details key={group} open={view === 'Agenda' || group === 'today' || group === 'overdue'}
          className="rounded-xl border border-slate-200 bg-white">
          <summary className="cursor-pointer p-4 text-sm font-semibold">{groups[group]} ({entries.length})</summary>
          <DayList items={entries}/>
        </details>
      })}
    </section>
  </>
}

export default function Calendar() {
  const [view, setView] = useState<View>('Month')
  const [selected, select] = useState(() => dateKey(new Date()))
  const [filters, setFilters] = useState(blank)
  const focus = new Date(selected)
  const month = new Date(selected.slice(0, 7) + '-01')
  const anchor = view === 'Week' ? focus : month
  const start = view === 'Agenda' ? month : plus(anchor, -((anchor.getUTCDay() + 6) % 7))
  const nextMonth = new Date(month)
  nextMonth.setUTCMonth(month.getUTCMonth() + 1)
  const length = view === 'Week' ? 7 : view === 'Month' ? 42 : plus(nextMonth, -1).getUTCDate()
  const days = Array.from({ length }, (_, i) => dateKey(plus(start, i)))
  const params = new URLSearchParams({ start: days[0], end: days[length - 1] })
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value)
  function move(step: number) {
    if (view === 'Week') select(dateKey(plus(focus, 7 * step)))
    else {
      const target = new Date(month)
      target.setUTCMonth(month.getUTCMonth() + step)
      select(dateKey(target))
    }
  }
  return <div className="mx-auto max-w-6xl space-y-4 text-slate-900">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex items-center gap-2 text-2xl font-bold"><CalendarDays className="text-indigo-600"/>Calendar</h1>
      <div className="flex rounded-lg border border-slate-200 bg-white p-1">
        {(['Month','Week','Agenda'] as const).map(mode => <button key={mode} onClick={() => setView(mode)} aria-pressed={view === mode}
          className="rounded-md px-3 py-2 text-sm font-medium aria-pressed:bg-blue-700 aria-pressed:text-white">{mode}</button>)}
      </div>
    </header>
    <div className="flex flex-wrap items-center gap-2">
      <button className={control} onClick={() => select(dateKey(new Date()))}>Today</button>
      <button aria-label="Previous period" className={control} onClick={() => move(-1)}><ChevronLeft size={16}/></button>
      <button aria-label="Next period" className={control} onClick={() => move(1)}><ChevronRight size={16}/></button>
      <h2 aria-live="polite" className="text-lg font-semibold">{view === 'Week' ? full.format(start) + ' – ' + full.format(plus(start,6)) : heading.format(focus)} · UTC</h2>
    </div>
    <div className="flex flex-wrap gap-2">{(Object.keys(labels) as (keyof typeof labels)[]).map(key =>
      <select key={key} aria-label={labels[key]} className={control} value={filters[key]} onChange={e => setFilters({ ...filters, [key]: e.target.value })}>
        <option value="">{labels[key]} · All</option>
        {choices[key].map(value => <option key={value} value={value}>{value === 'me' ? 'Assigned to me' : pretty(value)}</option>)}
      </select>)}
      <button className={control} onClick={() => setFilters(blank)}>Reset filters</button>
    </div>
    <Schedule key={params.toString()} query={params.toString()} view={view} days={days} selected={selected} select={select}/>
  </div>
}
