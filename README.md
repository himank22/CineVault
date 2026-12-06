# CineVault

CineVault is a public movie catalogue with a protected admin area. Viewers do not need accounts. Admins can upload and remove videos.

## Architecture

- React + Vite frontend served by Nginx.
- Node.js 22 + Express API.
- MySQL 8.4 for admin accounts and movie metadata.
- Private Amazon S3 bucket for video objects.
- Docker Compose for the initial single-EC2 deployment.
- GitHub Actions for backend syntax validation and frontend build checks.

The browser accesses the API through the same-origin `/api` Nginx proxy. Videos remain private in S3; the API streams them and supports HTTP byte ranges. The API uses the EC2 instance profile through the AWS SDK default credential provider chain. Do not put AWS access keys in application environment variables.

## Requirements

- Docker Engine and Docker Compose plugin.
- EC2 security group allowing inbound TCP 80 (and TCP 443 after HTTPS is configured); do not expose MySQL or API ports publicly.
- A private S3 bucket and an EC2 instance IAM role scoped to that bucket.

## IAM permissions

The API needs `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload`, `s3:ListBucketMultipartUploads`, and `s3:ListMultipartUploadParts`. Limit object actions to `arn:aws:s3:::YOUR_BUCKET/movies/*` and bucket-level multipart listing to the named bucket. Keep S3 Block Public Access enabled.

## First deployment

1. Provision a new EC2 instance and install Docker Engine plus the Compose plugin.
2. Attach the instance IAM role. For containers to obtain instance-profile credentials through IMDSv2, configure the EC2 metadata response hop limit to 2 and keep IMDSv2 required. Restrict metadata access as appropriate.
3. Clone this repository:
   ```bash
   git clone https://github.com/himank22/CineVault.git
   cd CineVault
   ```
4. Create the runtime environment file:
   ```bash
   cp .env.example .env
   chmod 600 .env
   nano .env
   ```
5. Set unique strong values for `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `JWT_SECRET` (at least 32 characters), `ADMIN_EMAIL`, and `ADMIN_PASSWORD`. Set `S3_BUCKET` and `AWS_REGION`. Set `CLIENT_ORIGIN` to the exact public origin, including scheme (for example `http://203.0.113.10` or `https://your-domain.example`). Never commit `.env`.
6. Confirm the instance role has the S3 permissions above. Do not add static AWS keys.
7. Start and inspect the stack:
   ```bash
   docker compose config
   docker compose up -d --build
   docker compose ps
   docker compose logs --tail=100 api web db
   ```
8. Verify `http://YOUR_EC2_PUBLIC_IP/api/health` returns HTTP 200 and the homepage loads. Sign in with the admin credentials from `.env`.

The initial admin is created only if its email does not already exist. Changing `ADMIN_PASSWORD` later does not reset an existing admin password.

## Upload and streaming

- Accepted extensions/MIME types: MP4, MKV, WebM and OGG.
- Upload limit defaults to 2 GB. Keep `MAX_VIDEO_SIZE_MB` and Nginx `client_max_body_size` aligned.
- Uploads are staged in a temporary Docker volume, transferred to S3 with multipart upload, then removed.
- MySQL stores the S3 object key in the existing `movies.video_path` column.
- Public streaming goes through the API and supports byte-range requests.
- Deletion removes the S3 object before deleting its metadata row.

Only upload and stream videos you own or are licensed to distribute.

## Operations

```bash
docker compose ps
docker compose logs -f api
docker compose logs -f web
docker compose restart api
docker compose up -d --build
```

### Database backup

```bash
mkdir -p backups
docker compose exec -T db sh -c 'exec mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers "$MYSQL_DATABASE"' > "backups/cinevault-$(date +%F-%H%M%S).sql"
```

Restore only into an intentionally selected database after taking a fresh backup:

```bash
cat backups/your-backup.sql | docker compose exec -T db sh -c 'exec mysql -u root -p"$MYSQL_ROOT_PASSWORD"'
```

## Data safety

- `mysql_data` stores the database and survives container replacement and ordinary `docker compose down`.
- Never run `docker compose down -v` on a live deployment unless you intentionally want to delete the database volume.
- S3 objects are outside Docker and are not removed by Compose.
- The upload temporary volume is not the permanent video store.
- Back up MySQL and verify S3 access before deleting an old VM or its disks.

For local API development, see `server/.env.example`. The Vite dev server proxies `/api` to `localhost:5000`.

## Future scaling

This is the cost-conscious single-instance starting point. A later migration can move the API to ECS Fargate, MySQL to RDS, and optionally add an Application Load Balancer and CloudFront without changing the public API contract.
