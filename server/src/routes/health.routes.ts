import { Router } from 'express'
import { env } from '../config/env'

const router = Router()

router.get('/', (_req, res) => {
  res.status(200).json({
    success: true,
    message: 'ClientFlow API is running',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString()
  })
})

export default router
