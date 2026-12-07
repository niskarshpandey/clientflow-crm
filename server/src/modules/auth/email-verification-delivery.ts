import { prisma } from '../../config/prisma'
import { env } from '../../config/env'

import {
  getMailSender,
  MailUnavailableError,
  type MailMessage,
  type MailSender,
} from '../mail/mail.service'

import {
  issueEmailVerification,
} from './email-verification.service'

import {
  isValidVerificationToken,
} from './email-verification-token'

export function buildVerificationEmail(
  email: string,
  token: string
): MailMessage {
  if (!isValidVerificationToken(token)) {
    throw new Error('Invalid verification token')
  }

  const url = new URL('/verify-email', env.CLIENT_URL)

  url.hash = new URLSearchParams({ token }).toString()

  const link = url.toString()

  return {
    to: email,
    subject: 'Verify your ClientFlow email address',
    text: [
      'Welcome to ClientFlow.',
      '',
      'Verify your email address using the link below:',
      link,
      '',
      'This link expires in 24 hours.',
      'Sign in to the account associated with this email.',
      '',
      'If you did not request this email, you can ignore it.',
      '',
      'The ClientFlow Team',
    ].join('\n'),
    html: `
      <div style="background:#f4f6fa;padding:32px 12px;
        font-family:Arial,sans-serif;color:#172033">
        <div style="max-width:540px;margin:auto;
          background:#ffffff;border:1px solid #e5e7eb;
          border-radius:14px;overflow:hidden">

          <div style="background:#111827;color:#ffffff;
            padding:24px 32px;font-size:24px;font-weight:bold">
            ClientFlow
          </div>

          <div style="padding:32px">
            <h1 style="font-size:24px;margin:0 0 20px">
              Verify your email address
            </h1>

            <p style="line-height:1.7;color:#475569">
              Welcome to ClientFlow. Confirm your email
              address to securely collaborate with your team.
            </p>

            <p style="margin:30px 0">
              <a href="${link}"
                style="display:inline-block;background:#4f46e5;
                color:#ffffff;padding:14px 24px;
                text-decoration:none;border-radius:8px;
                font-weight:bold">
                Verify email address
              </a>
            </p>

            <p style="font-size:14px;color:#64748b;
              line-height:1.7">
              This link expires in 24 hours.
              Sign in to the account associated with this email.
            </p>

            <p style="font-size:13px;color:#64748b;
              line-height:1.7">
              If you did not request this email,
              you can safely ignore it.
            </p>
          </div>

          <div style="background:#f8fafc;padding:20px 32px;
            font-size:12px;color:#64748b">
            ClientFlow | Business CRM and Operations
          </div>
        </div>
      </div>
    `,
  }
}

export async function requestVerificationEmail(
  userId: string,
  testSender?: MailSender
) {
  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: { emailVerifiedAt: true },
  })

  if (!account) {
    return { status: 'NOT_FOUND' } as const
  }

  if (account.emailVerifiedAt) {
    return { status: 'ALREADY_VERIFIED' } as const
  }

  let sender: MailSender

  try {
    if (testSender && env.NODE_ENV !== 'test') {
      throw new MailUnavailableError()
    }

    sender = testSender ?? getMailSender()
  } catch {
    return { status: 'DELIVERY_UNAVAILABLE' } as const
  }

  const result = await issueEmailVerification(userId)

  if (result.status !== 'ISSUED') {
    return result
  }

  try {
    await sender(
      buildVerificationEmail(result.email, result.token)
    )

    return {
      status: 'SENT',
      expiresAt: result.expiresAt,
    } as const
  } catch {
    return {
      status: 'DELIVERY_FAILED',
    } as const
  }
}
