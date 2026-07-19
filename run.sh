#!/usr/bin/env bash
# VoxStudio AI local orchestration — start infra + API + web + workers + VoxCPM bot.
# Usage: bash run.sh   (preferred)   or:  ./run.sh

set -euo pipefail

# Re-exec under bash if launched as `sh run.sh` (echo -e / arrays break under dash).
if [ -z "${BASH_VERSION:-}" ]; then
  exec bash "$0" "$@"
fi

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
CYAN='\033[0;36m'
NC='\033[0m'

log_info() { echo -e "${CYAN}[INFO]${NC} $1"; }
log_success() { echo -e "${GREEN}[SUCCESS]${NC} $1"; }
log_warning() { echo -e "${YELLOW}[WARNING]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

log_info "=================================================="
log_info "          VoxStudio AI Orchestration Script       "
log_info "=================================================="

# --- Prerequisites ---
log_info "Checking prerequisites..."

if ! command -v node >/dev/null 2>&1; then
  log_error "Node.js is not installed. Please install Node.js >= 20."
  exit 1
fi
NODE_VERSION=$(node -v | cut -d'v' -f2 | cut -d'.' -f1)
if [ "$NODE_VERSION" -lt 20 ]; then
  log_warning "Node.js version is $(node -v). Recommended version is >= 20."
fi
log_success "Node.js found: $(node -v)"

PYTHON_CMD=""
PYTHON_VERSION=""
for cmd in python3.13 python3.12 python3.11 python3 python; do
  if command -v "$cmd" >/dev/null 2>&1; then
    VERSION=$($cmd -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")' 2>/dev/null || echo "0.0")
    MAJOR=$(echo "$VERSION" | cut -d'.' -f1)
    MINOR=$(echo "$VERSION" | cut -d'.' -f2)
    if [ "$MAJOR" -eq 3 ] && [ "$MINOR" -ge 11 ]; then
      PYTHON_CMD="$cmd"
      PYTHON_VERSION="$VERSION"
      break
    fi
  fi
done

if [ -z "$PYTHON_CMD" ]; then
  for cmd in python3 python; do
    if command -v "$cmd" >/dev/null 2>&1; then
      VERSION=$($cmd -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")' 2>/dev/null || echo "0.0")
      MAJOR=$(echo "$VERSION" | cut -d'.' -f1)
      MINOR=$(echo "$VERSION" | cut -d'.' -f2)
      if [ "$MAJOR" -eq 3 ] && [ "$MINOR" -eq 10 ]; then
        PYTHON_CMD="$cmd"
        PYTHON_VERSION="$VERSION"
        log_warning "Using Python $PYTHON_VERSION (3.11+ preferred)."
        break
      fi
    fi
  done
fi

if [ -z "$PYTHON_CMD" ]; then
  log_error "Python >= 3.10 is required."
  exit 1
fi
log_success "Python found: $PYTHON_VERSION ($PYTHON_CMD)"

# --- .env ---
if [ ! -f .env ]; then
  log_warning ".env file not found. Creating default .env configuration..."
  cat > .env << 'EOF'
NODE_ENV=development
APP_NAME="VoxStudio AI"
APP_URL=http://localhost:3000
API_URL=http://localhost:8000
NEXT_PUBLIC_API_URL=http://localhost:8000

DATABASE_URL="postgresql://voxstudio:voxstudio@127.0.0.1:5433/voxstudio?schema=public"
REDIS_URL="redis://localhost:6380"

JWT_SECRET="voxstudio-dev-jwt-secret-key-32-chars-long!"
JWT_ACCESS_EXPIRE_MINUTES=60
JWT_REFRESH_EXPIRE_DAYS=7

CLOUDINARY_URL=cloudinary://<your_api_key>:<your_api_secret>@ueplk0q1
CLOUDINARY_CLOUD_NAME="ueplk0q1"
CLOUDINARY_API_KEY="your-api-key"
CLOUDINARY_API_SECRET="your-api-secret"
CLOUDINARY_FOLDER="voxstudio"

VOXCPM_ADAPTER=remote
VOXCPM_SERVICE_URL=http://localhost:8100
WHISPER_ADAPTER=stub
TRANSLATION_ADAPTER=stub
FACE_ANALYSIS_ADAPTER=stub
FACE_ANALYSIS_ENABLED=true
WORKER_CONCURRENCY=2

VOXCPM_PORT=8100
VOXCPM_LOCAL_DIR=./apps/ai-voxcpm/pretrained_models/VoxCPM2
VOXCPM_MODELS_DIR=./apps/ai-voxcpm/pretrained_models/VoxCPM2
VOXCPM_DEVICE=auto
DUBBING_USE_DEMUCS=false
LIPSYNC_ENABLED=false
WAV2LIP_SCRIPT=
WAV2LIP_CHECKPOINT=
WAV2LIP_DIR=
MUSETALK_ENABLED=false
MUSETALK_URL=http://localhost:8200
DEEPL_API_KEY=
EOF
  log_success "Created default .env file."
else
  log_success ".env file already exists."
fi

# Load .env safely (quoted values OK)
set -a
# shellcheck disable=SC1091
source "$ROOT_DIR/.env"
set +a

# Portable timeout (macOS often lacks GNU timeout)
run_with_timeout() {
  local secs="$1"
  shift
  python3 - "$secs" "$@" <<'PY'
import subprocess, sys
secs = float(sys.argv[1])
cmd = sys.argv[2:]
try:
    r = subprocess.run(cmd, timeout=secs)
    sys.exit(r.returncode)
except subprocess.TimeoutExpired:
    sys.exit(124)
PY
}

# Prefer host TCP probes — `docker` CLI can hang on this machine.
port_open() {
  local host="$1" port="$2"
  if command -v nc >/dev/null 2>&1; then
    nc -z -G 2 "$host" "$port" >/dev/null 2>&1 && return 0
  fi
  (echo >/dev/tcp/"$host"/"$port") >/dev/null 2>&1 && return 0
  return 1
}

# Probe DATABASE_URL host/port when set; default local Postgres.app :5432
pg_ready() {
  local port=5433
  if [[ "${DATABASE_URL:-}" =~ @[^/]+:([0-9]+)/ ]]; then
    port="${BASH_REMATCH[1]}"
  fi
  port_open 127.0.0.1 "$port" || port_open localhost "$port"
}
redis_ready() { port_open 127.0.0.1 6380 || port_open localhost 6380; }

# --- Docker / infra ---
log_info "Checking Postgres + Redis..."
if pg_ready && redis_ready; then
  log_success "Postgres and Redis are reachable — skipping docker compose."
else
  DOCKER_AVAILABLE=false
  if command -v docker >/dev/null 2>&1; then
    if run_with_timeout 5 docker info >/dev/null 2>&1; then
      DOCKER_AVAILABLE=true
    fi
  fi

  if [ "$DOCKER_AVAILABLE" = true ]; then
    log_success "Docker is running."
    log_info "Starting Docker Infrastructure (Postgres, Redis)..."
    docker compose -f infra/compose/docker-compose.yml up -d postgres redis

    log_info "Waiting for PostgreSQL to be healthy..."
    for i in $(seq 1 45); do
      if pg_ready; then
        log_success "PostgreSQL is healthy."
        break
      fi
      if [ "$i" -eq 45 ]; then
        log_error "PostgreSQL did not become ready in time."
        exit 1
      fi
      sleep 1
    done
  else
    log_warning "Docker daemon is not responding."
    log_warning "To use Docker containers, start Docker Desktop and re-run."
    log_info "Attempting to proceed with local Postgres/Redis on standard ports..."
    if ! pg_ready; then
      log_error ""
      log_error "═══════════════════════════════════════════════════════════════"
      log_error "  Cannot reach PostgreSQL."
      log_error "  Start it with one of:"
      log_error "    • Postgres.app (macOS) — https://postgresapp.com"
      log_error "    • brew services start postgresql@16"
      log_error "    • docker compose -f infra/compose/docker-compose.yml up -d (after starting Docker)"
      log_error "═══════════════════════════════════════════════════════════════"
      log_error ""
      exit 1
    fi
    if ! redis_ready; then
      log_warning "Redis is not reachable. Start it with: brew services start redis"
    fi
  fi
fi

# --- Node deps (skip full install when node_modules exists) ---
if [ ! -d node_modules ]; then
  log_info "Installing root Node.js dependencies..."
  npm install
else
  log_success "node_modules present — skipping npm install."
fi

# --- DB clients + non-interactive migrate ---
log_info "Generating JS Prisma client..."
npm run db:generate

log_info "Applying database migrations (non-interactive)..."
if pg_ready; then
  npx dotenv -e .env -- prisma migrate deploy --schema=packages/database/prisma/schema.prisma
else
  log_warning "PostgreSQL not reachable — skipping migration. You can run it later with:"
  log_warning "  npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma"
fi

log_info "Seeding the database..."
npm run db:seed || log_warning "Seed skipped or failed (continuing)."

# --- API venv ---
log_info "Setting up Python Virtual Environment for API backend..."
cd "$ROOT_DIR/apps/api"
if [ ! -d .venv ]; then
  $PYTHON_CMD -m venv .venv
  log_success "Created virtual environment for api."
  .venv/bin/pip install --upgrade pip
  .venv/bin/pip install -e ".[dev]"
else
  log_success "API venv exists — ensuring package is installed."
  .venv/bin/pip install -e ".[dev]" -q
fi
cd "$ROOT_DIR"
log_info "Generating Python Prisma client..."
npm run db:generate:py

# --- VoxCPM bot venv ---
log_info "Setting up Python Virtual Environment for Standalone VoxCPM Bot..."
cd "$ROOT_DIR/apps/ai-voxcpm"
if [ ! -d .venv ]; then
  $PYTHON_CMD -m venv .venv
  log_success "Created virtual environment for ai-voxcpm."
  .venv/bin/pip install --upgrade pip
  .venv/bin/pip install -r requirements.txt
else
  log_success "ai-voxcpm venv exists — ensuring requirements."
  .venv/bin/pip install -r requirements.txt -q
fi

# --- Auto-start services ---
if ! pg_ready; then
  log_info "PostgreSQL not running — starting via brew..."
  brew services start postgresql@16 2>/dev/null || \
    /opt/homebrew/opt/postgresql@16/bin/pg_ctl -D /opt/homebrew/var/postgresql@16 -l /opt/homebrew/var/postgresql@16/logfile start -o "-p 5433 -k /tmp" 2>/dev/null || \
    log_warning "Could not start PostgreSQL — start it manually."
fi
if ! redis_ready; then
  log_info "Redis not running — starting..."
  /opt/homebrew/opt/redis/bin/redis-server --port 6380 --daemonize yes --loglevel notice --logfile /opt/homebrew/var/log/redis.log 2>/dev/null || \
    log_warning "Could not start Redis — start it manually."
fi

# --- Start services ---
log_info "Starting services..."
BOT_PID=""

cleanup() {
  log_warning "\nShutting down VoxStudio AI services..."
  if [ -n "${BOT_PID:-}" ]; then
    log_info "Stopping Standalone VoxCPM Bot (PID $BOT_PID)..."
    kill "$BOT_PID" 2>/dev/null || true
  fi
  log_success "All processes stopped cleanly."
}
trap cleanup INT TERM EXIT

# Free port 8100 if a stale bot is holding it
if command -v lsof >/dev/null 2>&1; then
  STALE=$(lsof -ti tcp:8100 2>/dev/null || true)
  if [ -n "$STALE" ]; then
    log_warning "Port 8100 in use — stopping stale process(es): $STALE"
    kill -9 $STALE 2>/dev/null || true
    sleep 1
  fi
fi

log_info "Starting Standalone VoxCPM Bot on port 8100..."
cd "$ROOT_DIR/apps/ai-voxcpm"
# shellcheck disable=SC1091
source .venv/bin/activate
python main.py &
BOT_PID=$!
cd "$ROOT_DIR"

log_info "--------------------------------------------------"
log_info "  Frontend: http://localhost:3000"
log_info "  Backend API Docs: http://localhost:8000/docs"
log_info "  Workers Queue: http://localhost:8101"
log_info "  Standalone Bot: http://localhost:8100/health"
log_info "  Storage: Cloudinary"
log_info "--------------------------------------------------"
log_info "Starting Frontend, API Backend, and Workers via Turbo dev..."

npm run dev
