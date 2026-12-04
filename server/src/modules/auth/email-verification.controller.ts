import type { Request, Response } from 'express'

import {
  verificationRequestSchema,
  verificationConfirmSchema,
} from './email-verification.validation'

import {
  requestVerificationEmail,
} from './email-verification-delivery'

import {
  confirmEmailVerification,
} from './email-verification.service'

export async function requestVerification(
  req: Request,
  res: Response
) {
  res.setHeader('Cache-Control', 'no-store')

  if (!res.locals.userId) {
    res.status(401).json({
      success: false,
      message: 'Authentication required',
    })
    return
  }

  const parsed = verificationRequestSchema.safeParse(
    req.body === undefined ? {} : req.body
  )

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      code: 'INVALID_INPUT',
      message: 'Invalid verification request',
    })
    return
  }

  try {
    const result = await requestVerificationEmail(
      res.locals.userId
    )

    switch (result.status) {
      case 'SENT':
        res.status(200).json({
          success: true,
          code: 'VERIFICATION_SENT',
          message: 'Verification email submitted for delivery',
          data: {
            expiresAt: result.expiresAt,
          },
        })
        return

      case 'ALREADY_VERIFIED':
        res.status(200).json({
          success: true,
          code: 'ALREADY_VERIFIED',
          message: 'Email address is already verified',
        })
        return

      case 'COOLDOWN':
        res.setHeader(
          'Retry-After',
          String(result.retryAfterSeconds)
        )

        res.status(429).json({
          success: false,
          code: 'VERIFICATION_COOLDOWN',
          message: 'Please wait before requesting another email',
          retryAfterSeconds: result.retryAfterSeconds,
        })
        return

      case 'NOT_FOUND':
        res.status(401).json({
          success: false,
          message: 'Account not found',
        })
        return

      case 'DELIVERY_UNAVAILABLE':
        res.status(503).json({
          success: false,
          code: 'DELIVERY_UNAVAILABLE',
          message: 'Email delivery is currently unavailable',
        })
        return

      case 'DELIVERY_FAILED':
        res.setHeader('Retry-After', '60')

        res.status(503).json({
          success: false,
          code: 'DELIVERY_FAILED',
          message: 'Email could not be sent. Please try again later.',
        })
        return
    }
  } catch {
    console.error('Email verification request failed')

    res.status(500).json({
      success: false,
      message: 'Unable to request email verification',
    })
  }
}

export async function confirmVerification(
  req: Request,
  res: Response
) {
  res.setHeader('Cache-Control', 'no-store')

  if (!res.locals.userId) {
    res.status(401).json({
      success: false,
      message: 'Authentication required',
    })
    return
  }

  const parsed = verificationConfirmSchema.safeParse(
    req.body
  )

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      code: 'INVALID_TOKEN',
      message: 'Invalid verification token',
    })
    return
  }

  try {
    const result = await confirmEmailVerification(
      res.locals.userId,
      parsed.data.token
    )

    switch (result.status) {
      case 'VERIFIED':
        res.status(200).json({
          success: true,
          code: 'EMAIL_VERIFIED',
          message: 'Email verified successfully',
          data: {
            emailVerifiedAt: result.emailVerifiedAt,
          },
        })
        return

      case 'ALREADY_VERIFIED':
        res.status(200).json({
          success: true,
          code: 'ALREADY_VERIFIED',
          message: 'Email address is already verified',
        })
        return

      case 'INVALID_TOKEN':
        res.status(400).json({
          success: false,
          code: 'INVALID_TOKEN',
          message: 'Invalid or already used verification token',
        })
        return

      case 'EXPIRED_TOKEN':
        res.status(410).json({
          success: false,
          code: 'EXPIRED_TOKEN',
          message: 'Verification link has expired',
        })
        return

      case 'NOT_FOUND':
        res.status(401).json({
          success: false,
          message: 'Account not found',
        })
        return
    }
  } catch {
    console.error('Email verification confirmation failed')

    res.status(500).json({
      success: false,
      message: 'Unable to verify email address',
    })
  }
}
