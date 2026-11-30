# CineVault — Stage 1 Local MVP (MySQL)

Public movie catalogue with no viewer login, plus a protected admin area.

## Stack
React + Vite, Node.js + Express, MySQL + mysql2, JWT admin authentication, local video storage.

## Requirements
- Node.js 20+
- MySQL Server 8+ and MySQL Workbench

## Setup
1. In MySQL Workbench, connect to your local server and execute `server/sql/schema.sql` (or use the schema you already created with the same tables and columns).
2. In the project root run `npm install`.
3. Copy backend environment template:
   ```powershell
   Copy-Item server/.env.example server/.env
   ```
4. Edit `server/.env` with your MySQL password, database name `cinevault`, a long random `JWT_SECRET`, and your desired admin email/password.
5. Run from the project root:
   ```powershell
   npm run dev
   ```
6. Open `http://localhost:5173`; use the Admin button to sign in.

On first backend startup, the configured admin account is inserted into the `admins` table with a bcrypt password hash if that email does not already exist.

## API
- `GET /api/health` — checks API and MySQL connectivity
- `GET /api/movies` — public movie catalogue
- `GET /api/movies/:id/stream` — public video stream with byte-range support
- `POST /api/auth/login` — admin login
- `POST /api/movies` — admin-only movie creation
- `DELETE /api/movies/:id` — admin-only deletion

## Notes
Videos are stored on local disk for Stage 1; MySQL stores movie metadata and the video file path. Local storage is not suitable for multi-instance production deployment. Later stages will add cloud object storage, HLS transcoding and CDN delivery.

Only upload and stream movies you own or are licensed to distribute. Never commit `server/.env`.
