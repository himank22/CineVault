import jwt from 'jsonwebtoken'

export function requireAdmin(req, res, next) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) return res.status(401).json({message: 'Admin authentication required'})
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET)
    if (payload.role !== 'admin' || !payload.sub) throw new Error('Invalid admin token')
    req.admin = payload
    next()
  } catch {
    return res.status(401).json({message: 'Invalid or expired admin session'})
  }
}
