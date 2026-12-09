import { captureInvitationLink } from './utils/invitation-link'
import { captureVerificationLink } from './utils/verification-link'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

captureVerificationLink()
captureInvitationLink()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
