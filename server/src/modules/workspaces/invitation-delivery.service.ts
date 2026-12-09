import { env } from '../../config/env'

import {
  getMailSender,
  type MailMessage,
  type MailSender
} from '../mail/mail.service'

import { manageInvitation } from './invitation.service'
import type { CreateInvitationInput } from './invitation.validation'

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function buildInvitationEmail(
  email: string,
  workspaceName: string,
  role: CreateInvitationInput['role'],
  token: string
): MailMessage {
  if (!/^[a-f0-9]{64}$/.test(token)) {
    throw new Error('Invalid invitation token')
  }

  if (role !== 'USER' && role !== 'SUB_ADMIN') {
    throw new Error('Invalid invitation role')
  }

  const url = new URL('/accept-invitation', env.CLIENT_URL)
  url.hash = new URLSearchParams({ token }).toString()

  const link = url.toString()
  const safeLink = escapeHtml(link)
  const safeWorkspace = escapeHtml(workspaceName)

  const roleLabel = role === 'SUB_ADMIN'
    ? 'Sub Administrator'
    : 'Team Member'

  return {
    to: email,
    subject: 'You have been invited to join ClientFlow',
    text: [
      'You have received a ClientFlow workspace invitation.',
      '',
      'Workspace: ' + workspaceName,
      'Assigned role: ' + roleLabel,
      '',
      'Accept your invitation using the link below:',
      link,
      '',
      'This invitation expires in 48 hours.',
      'Sign in using the email address that received this invitation.',
      'Email verification is required before joining.',
      '',
      'If you were not expecting this invitation, you can ignore it.',
      '',
      'The ClientFlow Team'
    ].join('\n'),
    html: `
      <div style="background:#f4f6fa;padding:32px 12px;font-family:Arial,sans-serif;color:#172033">
        <div style="max-width:540px;margin:auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden">
          <div style="background:#111827;color:#ffffff;padding:24px 32px;font-size:24px;font-weight:bold">
            ClientFlow
          </div>
          <div style="padding:32px">
            <h1 style="font-size:24px;margin:0 0 20px">
              You've been invited!
            </h1>
            <p style="line-height:1.7;color:#475569">
              You have received an invitation to collaborate with your team on ClientFlow.
            </p>
            <div style="background:#f8fafc;padding:20px;border-radius:8px">
              <p>Workspace: <strong>${safeWorkspace}</strong></p>
              <p>Assigned role: <strong>${roleLabel}</strong></p>
            </div>
            <p style="margin:30px 0">
              <a href="${safeLink}" style="display:inline-block;background:#4f46e5;color:#ffffff;padding:14px 24px;text-decoration:none;border-radius:8px;font-weight:bold">
                Accept invitation
              </a>
            </p>
            <p style="font-size:14px;color:#64748b;line-height:1.7">
              This invitation expires in 48 hours.
              Sign in using the email address that received this invitation.
              Email verification is required before joining.
            </p>
            <p style="font-size:13px;color:#64748b">
              If you were not expecting this invitation, you can ignore it.
            </p>
          </div>
          <div style="background:#f8fafc;padding:20px 32px;font-size:12px;color:#64748b">
            ClientFlow | Business CRM and Operations
          </div>
        </div>
      </div>
    `
  }
}

export async function createAndDeliverInvitation(
  userId: string,
  workspaceId: string,
  input: CreateInvitationInput,
  testSender?: MailSender
) {
  let sender: MailSender

  try {
    if (testSender && env.NODE_ENV !== 'test') {
      return { status: 'DELIVERY_UNAVAILABLE' } as const
    }

    sender = testSender ?? getMailSender()
  } catch {
    return { status: 'DELIVERY_UNAVAILABLE' } as const
  }

  const result = await manageInvitation(
    userId,
    workspaceId,
    { type: 'CREATE', input }
  )

  if (result.status !== 'CREATED') {
    return { status: result.status } as const
  }

  try {
    await sender(buildInvitationEmail(
      result.data.email,
      result.workspaceName,
      result.data.role,
      result.token
    ))

    return {
      status: 'SENT',
      data: result.data
    } as const
  } catch {
    return {
      status: 'DELIVERY_FAILED',
      data: result.data
    } as const
  }
}
