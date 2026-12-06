import {Router} from 'express'
import multer from 'multer'
import path from 'path'
import fs from 'fs'
import {randomUUID} from 'crypto'
import {S3Client, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand} from '@aws-sdk/client-s3'
import {Upload} from '@aws-sdk/lib-storage'
import {pool} from '../db.js'
import {requireAdmin} from '../middleware/auth.js'

const router = Router()
const bucket = process.env.S3_BUCKET
const s3 = new S3Client({region: process.env.AWS_REGION || 'ap-southeast-2'})
const uploadDir = process.env.UPLOAD_TMP_DIR || '/tmp/cinevault-uploads'
fs.mkdirSync(uploadDir, {recursive: true})
const maxBytes = (Number(process.env.MAX_VIDEO_SIZE_MB) || 2048) * 1024 * 1024
const allowedTypes = new Map([
  ['.mp4', new Set(['video/mp4', 'application/octet-stream'])],
  ['.mkv', new Set(['video/x-matroska', 'video/mkv', 'application/octet-stream'])],
  ['.webm', new Set(['video/webm', 'application/octet-stream'])],
  ['.ogg', new Set(['video/ogg', 'application/ogg', 'application/octet-stream'])]
])
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => cb(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
  }),
  limits: {fileSize: maxBytes, files: 1},
  fileFilter: (req, file, cb) => {
    const accepted = allowedTypes.get(path.extname(file.originalname).toLowerCase())
    if (!accepted || !accepted.has(file.mimetype)) return cb(new Error('Unsupported video file type'))
    cb(null, true)
  }
})
const removeTempFile = async filePath => {
  if (filePath) await fs.promises.unlink(filePath).catch(() => {})
}
function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header || '')
  if (!match || (!match[1] && !match[2]) || size <= 0) return null
  let start, end
  if (!match[1]) {
    const suffixLength = Number(match[2])
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return null
    start = Math.max(size - suffixLength, 0)
    end = size - 1
  } else {
    start = Number(match[1])
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start) return null
  return {start, end}
}
const isS3Key = value => typeof value === 'string' && value.startsWith('movies/')

router.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(`
      SELECT m.id, m.title, m.description, m.release_year AS year,
             m.poster_url AS poster, m.created_at AS createdAt, g.name AS genre
      FROM movies m LEFT JOIN genres g ON g.id = m.genre_id
      ORDER BY m.created_at DESC
    `)
    res.json(rows.map(movie => ({...movie, videoUrl: `/api/movies/${movie.id}/stream`})))
  } catch (error) { next(error) }
})

router.post('/', requireAdmin, upload.single('video'), async (req, res, next) => {
  const tempPath = req.file?.path
  let s3Key
  try {
    if (!req.file) return res.status(400).json({message: 'A video file is required'})
    if (!bucket) throw new Error('S3_BUCKET is not configured')
    const {title, description = '', genre, year, poster = ''} = req.body
    const releaseYear = Number(year)
    if (typeof title !== 'string' || !title.trim() || typeof genre !== 'string' || !genre ||
        !Number.isInteger(releaseYear) || releaseYear < 1888 || releaseYear > 2100) {
      return res.status(400).json({message: 'Please provide a title, valid genre and release year'})
    }
    const [genreRows] = await pool.execute('SELECT id FROM genres WHERE name = ? LIMIT 1', [genre])
    if (!genreRows.length) return res.status(400).json({message: 'Unknown genre'})

    s3Key = `movies/${randomUUID()}${path.extname(req.file.originalname).toLowerCase()}`
    const uploader = new Upload({
      client: s3,
      params: {Bucket: bucket, Key: s3Key, Body: fs.createReadStream(tempPath), ContentLength: req.file.size, ContentType: req.file.mimetype},
      queueSize: 3,
      partSize: 8 * 1024 * 1024,
      leavePartsOnError: false
    })
    await uploader.done()
    const [result] = await pool.execute(
      `INSERT INTO movies (title, description, genre_id, release_year, poster_url, video_path, video_mime)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [title.trim(), description, genreRows[0].id, releaseYear, poster, s3Key, req.file.mimetype]
    )
    res.status(201).json({id: result.insertId, title: title.trim(), description, genre, year: releaseYear, poster, videoUrl: `/api/movies/${result.insertId}/stream`})
  } catch (error) {
    if (s3Key) await s3.send(new DeleteObjectCommand({Bucket: bucket, Key: s3Key}))
      .catch(cleanupError => console.error('S3 rollback failed:', cleanupError.message))
    next(error)
  } finally {
    await removeTempFile(tempPath)
  }
})

router.get('/:id/stream', async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).end()
    const [rows] = await pool.execute('SELECT video_path, video_mime FROM movies WHERE id = ? LIMIT 1', [Number(req.params.id)])
    const movie = rows[0]
    if (!movie) return res.status(404).end()

    if (isS3Key(movie.video_path)) {
      const head = await s3.send(new HeadObjectCommand({Bucket: bucket, Key: movie.video_path}))
      const size = Number(head.ContentLength)
      const rangeHeader = req.headers.range
      const range = rangeHeader ? parseRange(rangeHeader, size) : null
      if (rangeHeader && !range) {
        res.setHeader('Content-Range', `bytes */${size}`)
        return res.status(416).end()
      }
      const object = await s3.send(new GetObjectCommand({
        Bucket: bucket, Key: movie.video_path,
        ...(range ? {Range: `bytes=${range.start}-${range.end}`} : {})
      }))
      res.setHeader('Content-Type', movie.video_mime || head.ContentType || 'application/octet-stream')
      res.setHeader('Accept-Ranges', 'bytes')
      res.setHeader('Cache-Control', 'public, max-age=3600')
      res.setHeader('Content-Length', object.ContentLength)
      if (range) {
        res.setHeader('Content-Range', object.ContentRange)
        res.status(206)
      } else res.status(200)
      object.Body.on('error', error => {
        console.error('S3 response stream failed:', error.message)
        if (!res.headersSent) next(error)
        else res.destroy(error)
      })
      object.Body.pipe(res)
      return
    }

    // Compatibility path for any legacy row that points to a local uploads directory.
    const localPath = path.resolve(movie.video_path)
    const roots = [path.resolve(uploadDir), path.resolve('uploads')]
    if (!roots.some(root => localPath.startsWith(root + path.sep))) return res.status(404).end()
    const stat = await fs.promises.stat(localPath).catch(() => null)
    if (!stat?.isFile()) return res.status(404).end()
    const rangeHeader = req.headers.range
    const range = rangeHeader ? parseRange(rangeHeader, stat.size) : null
    if (rangeHeader && !range) {
      res.setHeader('Content-Range', `bytes */${stat.size}`)
      return res.status(416).end()
    }
    res.setHeader('Content-Type', movie.video_mime || 'application/octet-stream')
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('Cache-Control', 'private, max-age=3600')
    if (range) {
      res.writeHead(206, {'Content-Range': `bytes ${range.start}-${range.end}/${stat.size}`, 'Content-Length': range.end - range.start + 1})
      fs.createReadStream(localPath, range).pipe(res)
    } else {
      res.writeHead(200, {'Content-Length': stat.size})
      fs.createReadStream(localPath).pipe(res)
    }
  } catch (error) {
    if (error.name === 'NotFound' || error.$metadata?.httpStatusCode === 404) return res.status(404).end()
    next(error)
  }
})

router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(400).json({message: 'Invalid movie id'})
    const [rows] = await pool.execute('SELECT video_path FROM movies WHERE id = ? LIMIT 1', [Number(req.params.id)])
    if (!rows.length) return res.status(404).json({message: 'Movie not found'})
    const videoPath = rows[0].video_path
    if (isS3Key(videoPath)) {
      await s3.send(new DeleteObjectCommand({Bucket: bucket, Key: videoPath}))
    } else {
      const localPath = path.resolve(videoPath)
      const roots = [path.resolve(uploadDir), path.resolve('uploads')]
      if (roots.some(root => localPath.startsWith(root + path.sep))) await removeTempFile(localPath)
    }
    await pool.execute('DELETE FROM movies WHERE id = ?', [Number(req.params.id)])
    res.json({message: 'Movie deleted'})
  } catch (error) { next(error) }
})
export default router
