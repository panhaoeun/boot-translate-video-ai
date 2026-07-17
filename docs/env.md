# Environment Variables

Copy `.env.example` to `.env` and configure:

## Application

| Variable | Default | Description |
|----------|---------|-------------|
| `NODE_ENV` | `development` | Node environment |
| `APP_NAME` | `VoxStudio AI` | Application name |
| `APP_URL` | `http://localhost:3000` | Frontend URL |
| `API_URL` | `http://localhost:8000` | Backend URL |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Frontend API URL |

## Database

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | `postgresql://voxstudio:voxstudio@localhost:5433/voxstudio` | PostgreSQL connection |

## Redis

| Variable | Default | Description |
|----------|---------|-------------|
| `REDIS_URL` | `redis://localhost:6379` | Redis connection |

## JWT

| Variable | Default | Description |
|----------|---------|-------------|
| `JWT_SECRET` | (change me) | JWT signing secret |
| `JWT_ACCESS_EXPIRE_MINUTES` | `15` | Access token TTL |
| `JWT_REFRESH_EXPIRE_DAYS` | `7` | Refresh token TTL |

## Storage (Cloudinary)

| Variable | Default | Description |
|----------|---------|-------------|
| `CLOUDINARY_CLOUD_NAME` | — | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | — | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | — | Cloudinary API secret |
| `CLOUDINARY_FOLDER` | `voxstudio` | Folder prefix for uploaded assets |

## AI Adapters

| Variable | Default | Description |
|----------|---------|-------------|
| `VOXCPM_ADAPTER` | `stub` | `stub` or `local` |
| `WHISPER_ADAPTER` | `stub` | `stub` or `local` |
| `TRANSLATION_ADAPTER` | `stub` | `stub` or `deepl` |

## Workers

| Variable | Default | Description |
|----------|---------|-------------|
| `WORKER_CONCURRENCY` | `2` | Concurrent jobs per queue |

## Phase 5 (Enterprise)

| Variable | Description |
|----------|-------------|
| `STRIPE_SECRET_KEY` | Stripe billing |
| `GOOGLE_CLIENT_ID` | OAuth SSO |
| `GITHUB_CLIENT_ID` | OAuth SSO |
| `DEEPL_API_KEY` | Translation service |
| `OPENAI_API_KEY` | AI assistant LLM |
