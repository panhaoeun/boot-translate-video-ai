# Development Guide

## Local Setup

1. Copy environment: `cp .env.example .env`
2. Start infra: `docker compose -f infra/compose/docker-compose.yml up -d`
3. Install deps: `npm install`
4. Migrate DB: `npm run db:migrate && npm run db:seed`
5. Setup Python API (see README)
6. Run all services: `npm run dev`

## Database

Schema lives in `packages/database/prisma/schema.prisma`.

```bash
# Generate clients (JS + Python)
npm run db:generate

# Create migration
npm run db:migrate

# Open Prisma Studio
npm run db:studio
```

## API Development

```bash
cd apps/api
source .venv/bin/activate
PYTHONPATH=. uvicorn src.main:app --reload --port 8000
```

OpenAPI docs: http://localhost:8000/docs

## Worker Development

```bash
npm run dev --workspace=@voxstudio/workers
```

Workers require FFmpeg installed locally for metadata/thumbnail/proxy jobs.

For **Import from URL** (YouTube, TikTok, etc.), install `yt-dlp` on the worker machine:

```bash
brew install yt-dlp
# or
pip install -U yt-dlp
```

Optional (recommended) for higher-quality merges and media processing:

```bash
brew install ffmpeg
```

Optional speed boost for fragment downloads:

```bash
brew install aria2
```

Direct `.mp4` / `.webm` / `.mov` links do not need yt-dlp. Share links such as
`https://youtu.be/VIDEO_ID?si=…` are normalized to canonical YouTube watch URLs before download.
Imports prefer a progressive ≤720p file when ffmpeg is unavailable (faster and more reliable).

## AI Dubbing Studio (Phase 1)

Pipeline (ordered, chained by workers):

`SPEECH → SPEAKER_ANALYSIS → TRANSLATION → VOICE_SEGMENT → SUBTITLE → AUDIO_MIX → RENDER`

1. Start VoxCPM2 bot: `cd apps/ai-voxcpm && source .venv/bin/activate && python main.py` (port 8100)
2. Set `VOXCPM_ADAPTER=remote` and `VOXCPM_SERVICE_URL=http://localhost:8100`
3. Create a translation from the Translation page — only `SPEECH` is enqueued; the rest chains automatically
4. Open **Timeline Editor** (`/editor?project=…`) to edit speakers, emotion intensity, and regenerate segments
5. Export via the editor **Export** button (`POST /api/v1/exports`) for MP4 + SRT

Lip sync is a Phase 2 no-op (`LIPSYNC_ENABLED=false`). Optional Demucs stem separation is off by default (`DUBBING_USE_DEMUCS=false`); Phase 1 ducks original audio under new dialogue with ffmpeg.

## Frontend Development

```bash
npm run dev --workspace=web
```

Set `NEXT_PUBLIC_API_URL=http://localhost:8000` in `.env`.

## Testing

```bash
# API tests
cd apps/api && pytest tests/ -v

# Web lint
npm run lint --workspace=web
```

## Adding a New Module

1. Create Prisma models in `schema.prisma`
2. Run migration
3. Add `application/{module}/` handlers and DTOs
4. Add `presentation/routers/{module}.py`
5. Register router in `main.py`
6. Add frontend feature under `apps/web/src/features/`
7. Add worker queue if async processing needed
