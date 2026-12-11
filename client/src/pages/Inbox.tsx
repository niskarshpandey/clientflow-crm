import { useEffect, useState } from 'react'
import { NoticeList } from '../components/layout/Notifications'
import { workspaceRequest } from '../api/client'
import { useWorkspaceId } from '../hooks/useWorkspace'
import { useAuth } from '../hooks/useAuth'

const labels = { assignments: 'Assignments', updates: 'Status changes', deadlines: 'Deadline reminders', team: 'Team updates' }
type Preferences = Record<keyof typeof labels, boolean>

function PreferencesPanel() {
  const workspace = useWorkspaceId()
  const { token } = useAuth()
  const [values, setValues] = useState<Preferences>()
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    workspaceRequest<{ data: Preferences }>(workspace, '/notifications/preferences', { signal: controller.signal }, token)
      .then(result => { if (!controller.signal.aborted) setValues(result.data) })
      .catch(() => { if (!controller.signal.aborted) setMessage('Preferences unavailable.') })
    return () => controller.abort()
  }, [workspace, token, retry])
  async function save() {
    if (!token || !values) return
    setSaving(true)
    try {
      await workspaceRequest(workspace, '/notifications/preferences', { method: 'PUT', body: JSON.stringify(values) }, token)
      setMessage('Preferences saved.')
    } catch { setMessage('Could not save preferences.') }
    finally { setSaving(false) }
  }
  return <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
    <summary className="cursor-pointer font-semibold">Notification preferences</summary>
    <p className="my-3 text-slate-600">Choose future alerts for this workspace. Role changes are always delivered.</p>
    {values && <fieldset disabled={saving} className="flex flex-wrap gap-4">
      {(Object.keys(labels) as (keyof Preferences)[]).map(key => <label key={key}>
        <input type="checkbox" checked={values[key]} onChange={() => {
          setMessage('')
          setValues({ ...values, [key]: !values[key] })
        }}/> {labels[key]}</label>)}
      <button className="font-medium text-blue-700" onClick={save}>Save preferences</button>
    </fieldset>}
    <p role="status">{message}</p>
    {!values && message && <button onClick={() => { setMessage(''); setRetry(n => n + 1) }}>Retry preferences</button>}
  </details>
}

export default function Inbox() {
  const [unread, setUnread] = useState(false)
  const [page, move] = useState(1)
  return <div className="mx-auto max-w-4xl space-y-5 text-slate-900">
    <h1 className="text-2xl font-bold">Notifications</h1>
    <PreferencesPanel/>
    <section aria-label="Inbox" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex gap-2 px-4 pt-4">{[false,true].map(filter =>
        <button key={String(filter)} aria-pressed={filter === unread} className="rounded-lg px-4 py-2 text-sm aria-pressed:bg-blue-100 aria-pressed:text-blue-800"
          onClick={() => { setUnread(filter); move(1) }}>{filter ? 'Unread' : 'All'}</button>)}</div>
      <NoticeList key={String(unread) + page} page={page} unread={unread} move={move}/>
    </section>
  </div>
}
