import mysql from 'mysql2/promise'
import bcrypt from 'bcryptjs'

export const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'cinevault',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'cinevault',
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
  queueLimit: 0,
  charset: 'utf8mb4',
  enableKeepAlive: true,
  keepAliveInitialDelay: 0
})

export async function initializeDatabase() {
  await pool.query('SELECT 1')
  const email = process.env.ADMIN_EMAIL?.trim()
  const password = process.env.ADMIN_PASSWORD
  if (!email || !password) throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD must be configured')
  const [rows] = await pool.execute('SELECT id FROM admins WHERE email = ? LIMIT 1', [email])
  if (rows.length === 0) {
    const passwordHash = await bcrypt.hash(password, 12)
    await pool.execute('INSERT INTO admins (email, password_hash) VALUES (?, ?)', [email, passwordHash])
    console.info('Initial CineVault admin account created')
  } else {
    console.info('CineVault admin account is ready')
  }
}
