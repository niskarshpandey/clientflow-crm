import { env } from './config/env'
import app from './app'

function onListening() {
  console.log(`ClientFlow API running at http://localhost:${env.PORT}`)
  console.log(`Environment: ${env.NODE_ENV}`)
}

if (env.NODE_ENV === 'test') {
  app.listen(env.PORT, 'localhost', onListening)
} else {
  app.listen(env.PORT, onListening)
}
