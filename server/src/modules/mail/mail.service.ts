import nodemailer from 'nodemailer'
import { smtpSchema } from '../../config/operations'
import { env } from '../../config/env'

export type MailMessage = {
  to: string
  subject: string
  text: string
  html: string
}

export type MailSender = (
  message: MailMessage
) => Promise<void>

export class MailUnavailableError extends Error {
  constructor() {
    super('Email delivery is unavailable')
    this.name = 'MailUnavailableError'
  }
}

let cachedSender: MailSender | undefined

export function getMailSender(): MailSender {
  if (env.NODE_ENV === 'test') {
    throw new MailUnavailableError()
  }

  if (cachedSender) {
    return cachedSender
  }

  const result = smtpSchema.safeParse(process.env)

  if (!result.success) {
    throw new MailUnavailableError()
  }

  const config = result.data

  const transporter = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_PORT === 465,
    requireTLS: config.SMTP_PORT !== 465,
    auth: {
      user: config.SMTP_USER,
      pass: config.SMTP_PASSWORD,
    },
    tls: {
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    logger: false,
    debug: false,
    disableFileAccess: true,
    disableUrlAccess: true,
  })

  cachedSender = async (message) => {
    try {
      const result = await transporter.sendMail({
        from: {
          name: 'ClientFlow',
          address: config.SMTP_FROM,
        },
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      })

      if (
        result.accepted.length !== 1 ||
        result.rejected.length !== 0
      ) {
        throw new MailUnavailableError()
      }
    } catch {
      throw new MailUnavailableError()
    }
  }

  return cachedSender
}
