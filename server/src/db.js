import mysql from 'mysql2/promise'
import bcrypt from 'bcryptjs'

export const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'cinevault',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  charset: 'utf8mb4'
})

export async function initializeDatabase() {
  // Fail fast if schema was not created in MySQL Workbench.
  await pool.query('SELECT 1')
  const email = process.env.ADMIN_EMAIL
  const password = process.env.ADMIN_PASSWORD
  if (!email || !password) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD in server/.env')
  }
  const [rows] = await pool.execute('SELECT id FROM admins WHERE email = ?', [email])
  if (rows.length === 0) {
    const passwordHash = await bcrypt.hash(password, 12)
    await pool.execute(
      'INSERT INTO admins (email, password_hash) VALUES (?, ?)',
      [email, passwordHash]
    )
    console.log(`Created initial admin account: ${email}`)
  } else {
    console.log(`Admin account ready: ${email}`)
  }
}
