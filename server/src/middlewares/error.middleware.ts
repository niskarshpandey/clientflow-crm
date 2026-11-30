import type { ErrorRequestHandler } from 'express'

export const errorHandler: ErrorRequestHandler = (
  error,
  _req,
  res,
  next
) => {
  if (res.headersSent) {
    next(error)
    return
  }

  if (error?.type === 'entity.parse.failed') {
    res.status(400).json({
      success: false,
      message: 'Invalid JSON request body'
    })
    return
  }

  if (error?.type === 'entity.too.large') {
    res.status(413).json({
      success: false,
      message: 'Request body is too large'
    })
    return
  }

  if (error?.type === 'encoding.unsupported' ||
      error?.type === 'charset.unsupported') {
    res.status(415).json({
      success: false,
      message: 'Unsupported request encoding'
    })
    return
  }

  console.error('Unhandled request error')

  res.status(500).json({
    success: false,
    message: 'Internal server error'
  })
}
