import { useContactAccess } from '../../hooks/useWorkspace'
import { Building2 } from 'lucide-react'
import {
  CalendarDays,
  Bell,
  History,
  LayoutDashboard,
  Users,
  ContactRound,
  FolderKanban,
  ClipboardList,
  Settings,
  Workflow,
  X,
} from 'lucide-react'
import { NavLink } from 'react-router-dom'
import WorkspaceSwitcher from './WorkspaceSwitcher'

const navigation = [
  { name: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
  { name: 'Calendar', path: '/calendar', icon: CalendarDays },
  { name: 'Notifications', path: '/notifications', icon: Bell },
  { name: 'Activity History', path: '/activity', icon: History },
  { name: 'Leads', path: '/leads', icon: ContactRound },
  { name: 'Clients', path: '/clients', icon: Users },
  { name: 'Projects', path: '/projects', icon: FolderKanban },
  { name: 'Tasks', path: '/tasks', icon: ClipboardList },
  { name: 'Workspaces', path: '/workspaces', icon: Building2 },
  { name: 'Team', path: '/team', icon: Users },
  { name: 'Settings', path: '/settings', icon: Settings },
]

type SidebarProps = {
  mobile?: boolean
  onClose?: () => void
}

export default function Sidebar({
  mobile = false,
  onClose,
}: SidebarProps) {
  const { canManage } = useContactAccess()
  return (
    <aside
      className={`flex w-64 max-w-full flex-col border-r border-slate-200 bg-white p-5 ${
        mobile ? 'h-full overflow-y-auto' : 'min-h-screen'
      }`}
    >
      <div className="mb-8 flex items-center gap-3">
        <div className="shrink-0 rounded-xl bg-indigo-600 p-2 text-white">
          <Workflow size={24} />
        </div>

        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-slate-900">
            ClientFlow
          </h1>
          <p className="text-xs text-slate-500">
            Business Workspace
          </p>
        </div>

        {mobile && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="shrink-0 rounded-lg p-2 text-slate-500 hover:bg-slate-100"
          >
            <X size={20} />
          </button>
        )}
      </div>

      <WorkspaceSwitcher />

      <nav
        aria-label="Main navigation"
        className="flex flex-1 flex-col gap-2"
      >
        {navigation.map(item => {
          if (!canManage && (item.path === '/leads' || item.path === '/clients')) return null
          const Icon = item.icon

          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/dashboard'}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'text-slate-600 hover:bg-slate-100'
                }`
              }
            >
              <Icon size={19} />
              {item.name}
            </NavLink>
          )
        })}
      </nav>

      <div className="mt-5 border-t border-slate-200 pt-5">
        <p className="text-sm font-semibold text-slate-800">
          ClientFlow CRM
        </p>
        <p className="text-xs text-slate-500">
          Development Version
        </p>
      </div>
    </aside>
  )
}
