import {Router} from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import rateLimit from 'express-rate-limit'
import {pool} from '../db.js'

const router = Router()
const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {message: 'Too many login attempts. Try again later.'}
})

router.post('/login', loginLimit, async (req, res) => {
  try {
    const {email, password} = req.body || {}
    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({message: 'Email and password are required'})
    }
    const [rows] = await pool.execute(
      'SELECT id, email, password_hash FROM admins WHERE email = ? LIMIT 1',
      [email.trim()]
    )
    const admin = rows[0]
    if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
      return res.status(401).json({message: 'Incorrect email or password'})
    }
    const token = jwt.sign(
      {sub: admin.id, role: 'admin', email: admin.email},
      process.env.JWT_SECRET,
      {expiresIn: '8h'}
    )
    res.json({token})
  } catch (error) {
    console.error('Admin login error:', error.message)
    res.status(500).json({message: 'Could not complete admin login'})
  }
})

export default router
