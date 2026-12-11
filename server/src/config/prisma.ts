import { env } from './env'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../generated/prisma/client'

const adapter = new PrismaPg({
  connectionString: env.DATABASE_URL,
  max: env.DB_POOL_SIZE,
  connectionTimeoutMillis: 5000
})

export const prisma = new PrismaClient({
  adapter
})
