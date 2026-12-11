import { useContactAccess } from './hooks/useWorkspace'
import { lazy } from 'react'
import AcceptInvitation from './pages/auth/AcceptInvitation'
import EmailVerificationBanner from './components/auth/EmailVerificationBanner'
import VerifyEmail from './pages/auth/VerifyEmail'
import {
  BrowserRouter,
  Routes,
  Outlet,
  Route,
  Navigate
} from 'react-router-dom'

import DashboardLayout from './components/layout/DashboardLayout'
import Dashboard from './pages/Dashboard'
import Login from './pages/auth/Login'
import Register from './pages/auth/Register'
import ProtectedRoute from './components/auth/ProtectedRoute'
import { AuthProvider } from './context/AuthProvider'
import { WorkspaceProvider } from './context/WorkspaceProvider'



const Inbox = lazy(() => import('./pages/Inbox'))
const ActivityHistory = lazy(() => import('./pages/ActivityHistory'))
const Team = lazy(() => import('./pages/Team'))
const Workspaces = lazy(() => import('./pages/Workspaces'))
const Settings = lazy(() => import('./pages/Settings'))
const Tasks = lazy(() => import('./pages/tasks/Tasks'))
const Projects = lazy(() => import('./pages/projects/Projects'))
const Clients = lazy(() => import('./pages/clients/Clients'))
const Leads = lazy(() => import('./pages/leads/Leads'))
const Calendar = lazy(() => import('./pages/Calendar'))

function ContactRoutes() {
  const { canManage } = useContactAccess()
  return canManage ? <Outlet /> : <Navigate to="/dashboard" replace />
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/accept-invitation" element={<AcceptInvitation />} />
          <Route path="/login" element={<Login />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/register" element={<Register />} />

          <Route element={<ProtectedRoute />}>
            <Route element={
              <WorkspaceProvider>
                <DashboardLayout />
              </WorkspaceProvider>
            }>
              <Route
                index
                element={<Navigate to="/dashboard" replace />}
              />

              <Route
                path="dashboard"
                element={
                  <>
                    <EmailVerificationBanner />
                    <Dashboard />
                  </>
                }
              />

              <Route
                path="workspaces"
                element={<Workspaces />}
              />

              <Route path="calendar" element={<Calendar />} />
              <Route path="notifications" element={<Inbox />} />
              <Route path="activity" element={<ActivityHistory />} />
              <Route path="team" element={<Team />} />

              <Route element={<ContactRoutes />}>
                <Route path="leads" element={<Leads />} />
                <Route path="clients" element={<Clients />} />
              </Route>

              <Route
                path="projects"
                element={<Projects />}
              />
              <Route
                path="tasks"
                element={<Tasks />}
              />

              <Route
                path="settings"
                element={<Settings />}
              />
            </Route>
          </Route>

          <Route
            path="*"
            element={<Navigate to="/dashboard" replace />}
          />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
