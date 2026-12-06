import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import authRoutes from './routes/auth.js'
import movieRoutes from './routes/movies.js'
import {initializeDatabase, pool} from './db.js'

const requiredEnv = ['DB_PASSWORD', 'JWT_SECRET', 'ADMIN_EMAIL', 'ADMIN_PASSWORD', 'S3_BUCKET']
const missingEnv = requiredEnv.filter(key => !process.env[key]?.trim())
if (missingEnv.length) {
  console.error(`Missing required environment variables: ${missingEnv.join(', ')}`)
  process.exit(1)
}
if (process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET must contain at least 32 characters')
  process.exit(1)
}

const app = express()
app.disable('x-powered-by')
app.set('trust proxy', 1)
app.use(helmet({crossOriginResourcePolicy: {policy: 'cross-origin'}, contentSecurityPolicy: false}))
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map(x => x.trim()).filter(Boolean)
app.use(cors({origin: allowedOrigins, credentials: false}))
app.use(express.json({limit: '1mb'}))
app.use('/api', rateLimit({windowMs: 60 * 1000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false}))

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1')
    res.status(200).json({status: 'ok', database: 'ok'})
  } catch {
    res.status(503).json({status: 'error', database: 'unavailable'})
  }
})
app.use('/api/auth', authRoutes)
app.use('/api/movies', movieRoutes)

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({message: 'Video exceeds the configured upload limit'})
  if (err.name === 'MulterError') return res.status(400).json({message: err.message})
  if (err.message === 'Unsupported video file type') return res.status(400).json({message: err.message})
  console.error('Request failed:', {method: req.method, path: req.path, message: err.message, code: err.code})
  res.status(500).json({message: 'Something went wrong on the server'})
})

let server
let shuttingDown = false
async function start() {
  await initializeDatabase()
  const port = Number(process.env.PORT || 5000)
  server = app.listen(port, '0.0.0.0', () => console.info(`CineVault API listening on port ${port}`))
}
async function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.info(`${signal} received; shutting down gracefully`)
  if (server) await new Promise(resolve => server.close(resolve))
  await pool.end().catch(error => console.error('Database pool shutdown failed:', error.message))
  process.exit(0)
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
start().catch(async error => {
  console.error('CineVault startup failed:', error.message)
  await pool.end().catch(() => {})
  process.exit(1)
})
