import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import authRoutes from './routes/auth.js'
import movieRoutes from './routes/movies.js'
import {initializeDatabase, pool} from './db.js'

const app = express()
app.use(helmet({crossOriginResourcePolicy: {policy: 'cross-origin'}, contentSecurityPolicy: false}))
app.use(cors({origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173'}))
app.use(express.json({limit: '1mb'}))

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1')
    res.json({status: 'ok', database: 'mysql'})
  } catch {
    res.status(503).json({status: 'error', database: 'unavailable'})
  }
})
app.use('/api/auth', authRoutes)
app.use('/api/movies', movieRoutes)

app.use((err, req, res, next) => {
  console.error(err)
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({message: 'Video exceeds the configured size limit'})
  if (err.name === 'MulterError') return res.status(400).json({message: err.message})
  if (err.message?.includes('Only MP4')) return res.status(400).json({message: err.message})
  res.status(500).json({message: 'Something went wrong on the server'})
})

const port = process.env.PORT || 5000
initializeDatabase()
  .then(() => app.listen(port, () => console.log(`CineVault API running on ${port}`)))
  .catch(error => {
    console.error('Startup failed:', error.message)
    process.exit(1)
  })
