import {Router} from 'express'
import multer from 'multer'
import path from 'path'
import fs from 'fs'
import {randomUUID} from 'crypto'
import {pool} from '../db.js'
import {requireAdmin} from '../middleware/auth.js'

const router = Router()
const uploadDir = path.resolve('uploads')
fs.mkdirSync(uploadDir, {recursive: true})
const allowedMime = new Set(['video/mp4', 'video/webm', 'video/ogg', 'video/x-matroska', 'video/mkv', 'application/octet-stream'])
const allowedExt = new Set(['.mp4', '.webm', '.ogg', '.mkv'])
const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (req, file, cb) => cb(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
})
const maxBytes = (Number(process.env.MAX_VIDEO_SIZE_MB) || 2048) * 1024 * 1024
const upload = multer({
  storage,
  limits: {fileSize: maxBytes},
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();

    const allowedExtensions = [
        '.mp4',
        '.mkv',
        '.webm',
        '.ogg'
    ];

    console.log("File:", file.originalname);
    console.log("MIME:", file.mimetype);

    if (allowedExtensions.includes(ext)) {
        cb(null, true);
    } else {
        cb(new Error('Unsupported video extension'), false);
    }
}
})

router.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(`
      SELECT m.id, m.title, m.description, m.release_year AS year,
             m.poster_url AS poster, m.created_at AS createdAt,
             g.name AS genre
      FROM movies m
      LEFT JOIN genres g ON g.id = m.genre_id
      ORDER BY m.created_at DESC
    `)
    res.json(rows.map(movie => ({...movie, videoUrl: `/api/movies/${movie.id}/stream`})))
  } catch (error) { next(error) }
})

router.post('/', requireAdmin, upload.single('video'), async (req, res, next) => {
  const savedPath = req.file?.path
  try {
    if (!req.file) return res.status(400).json({message: 'A video file is required'})
    const {title, description = '', genre, year, poster = ''} = req.body
    if (!title?.trim() || !genre || !Number.isInteger(Number(year)) || Number(year) < 1888 || Number(year) > 2100) {
      fs.unlink(savedPath, () => {})
      return res.status(400).json({message: 'Please provide a title, valid genre and release year'})
    }
    const [genreRows] = await pool.execute('SELECT id FROM genres WHERE name = ? LIMIT 1', [genre])
    if (!genreRows.length) {
      fs.unlink(savedPath, () => {})
      return res.status(400).json({message: 'Unknown genre'})
    }
    const [result] = await pool.execute(
      `INSERT INTO movies (title, description, genre_id, release_year, poster_url, video_path, video_mime)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [title.trim(), description, genreRows[0].id, Number(year), poster, savedPath, req.file.mimetype]
    )
    res.status(201).json({id: result.insertId, title: title.trim(), description, genre, year: Number(year), poster, videoUrl: `/api/movies/${result.insertId}/stream`})
  } catch (error) {
    if (savedPath) fs.unlink(savedPath, () => {})
    next(error)
  }
})

router.get('/:id/stream', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).end()
    const [rows] = await pool.execute(
      'SELECT video_path, video_mime FROM movies WHERE id = ? LIMIT 1',
      [Number(req.params.id)]
    )
    const movie = rows[0]
    if (!movie || !fs.existsSync(movie.video_path)) return res.status(404).end()
    const stat = fs.statSync(movie.video_path)
    const range = req.headers.range
    res.setHeader('Content-Type', movie.video_mime || 'application/octet-stream')
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('Cache-Control', 'private, max-age=3600')
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-')
      const start = Number(parts[0])
      const end = parts[1] ? Math.min(Number(parts[1]), stat.size - 1) : stat.size - 1
      if (!Number.isInteger(start) || start < 0 || start >= stat.size || end < start) return res.status(416).end()
      res.writeHead(206, {'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1})
      fs.createReadStream(movie.video_path, {start, end}).pipe(res)
    } else {
      res.writeHead(200, {'Content-Length': stat.size})
      fs.createReadStream(movie.video_path).pipe(res)
    }
  } catch (error) { next(error) }
})

router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({message: 'Invalid movie id'})
    const [rows] = await pool.execute('SELECT video_path FROM movies WHERE id = ? LIMIT 1', [Number(req.params.id)])
    if (!rows.length) return res.status(404).json({message: 'Movie not found'})
    await pool.execute('DELETE FROM movies WHERE id = ?', [Number(req.params.id)])
    fs.unlink(rows[0].video_path, () => {})
    res.json({message: 'Movie deleted'})
  } catch (error) { next(error) }
})

export default router
