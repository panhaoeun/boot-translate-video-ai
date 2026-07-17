#!/usr/bin/env bash

# Exit immediately if a command exits with a non-zero status
set -e

# Setup colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

log_info() {
    echo -e "${CYAN}[INFO]${NC} $1"
}

log_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

log_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

log_info "=================================================="
log_info "          VoxStudio AI Orchestration Script       "
log_info "=================================================="

# 1. Prerequisite Checks
log_info "Checking prerequisites..."

# Node.js check
if ! command -v node &> /dev/null; then
    log_error "Node.js is not installed. Please install Node.js >= 20."
    exit 1
fi
NODE_VERSION=$(node -v | cut -d'v' -f2 | cut -d'.' -f1)
if [ "$NODE_VERSION" -lt 20 ]; then
    log_warning "Node.js version is $(node -v). Recommended version is >= 20."
fi
log_success "Node.js found: $(node -v)"

# Python check
PYTHON_CMD=""
PYTHON_VERSION=""

# 1. Search for Python >= 3.11 binary names first (e.g. from Homebrew)
for cmd in python3.13 python3.12 python3.11 python3 python; do
    if command -v "$cmd" &> /dev/null; then
        VERSION=$($cmd -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")' 2>/dev/null || echo "0.0")
        MAJOR=$(echo "$VERSION" | cut -d'.' -f1)
        MINOR=$(echo "$VERSION" | cut -d'.' -f2)
        if [ "$MAJOR" -eq 3 ] && [ "$MINOR" -ge 11 ] || [ "$MAJOR" -gt 3 ]; then
            PYTHON_CMD="$cmd"
            PYTHON_VERSION="$VERSION"
            break
        fi
    fi
done

# 2. If no Python >= 3.11 was found, check if a Python >= 3.10 fallback is available
if [ -z "$PYTHON_CMD" ]; then
    log_warning "No Python >= 3.11 found. Checking for Python 3.10 compatibility..."
    for cmd in python3 python; do
        if command -v "$cmd" &> /dev/null; then
            VERSION=$($cmd -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")' 2>/dev/null || echo "0.0")
            MAJOR=$(echo "$VERSION" | cut -d'.' -f1)
            MINOR=$(echo "$VERSION" | cut -d'.' -f2)
            if [ "$MAJOR" -eq 3 ] && [ "$MINOR" -eq 10 ]; then
                PYTHON_CMD="$cmd"
                PYTHON_VERSION="$VERSION"
                log_warning "Using Python $PYTHON_VERSION. Some libraries/dependencies might suggest Python 3.11+."
                break
            fi
        fi
    done
fi

if [ -z "$PYTHON_CMD" ]; then
    log_error "Python is not installed or version is below 3.10. Please install Python >= 3.11."
    exit 1
fi
log_success "Python found: $PYTHON_VERSION ($PYTHON_CMD)"

# Docker check
if ! command -v docker &> /dev/null; then
    log_error "Docker is not installed. Docker & Docker Compose are required."
    exit 1
fi

if ! docker info &> /dev/null; then
    log_warning "Docker daemon is not running. Attempting to start Docker Desktop..."
    if [[ "$OSTYPE" == "darwin"* ]]; then
        open -a Docker
        log_info "Waiting for Docker daemon to start (this may take up to a minute)..."
        for i in {1..30}; do
            if docker info &> /dev/null; then
                log_success "Docker daemon started successfully."
                break
            fi
            sleep 2
        done
    fi
    
    if ! docker info &> /dev/null; then
        log_error "Docker daemon is not running and could not be started automatically. Please open Docker Desktop manually and try again."
        exit 1
    fi
else
    log_success "Docker is running."
fi

# 2. Environment Variables (.env) Setup
if [ ! -f .env ]; then
    log_warning ".env file not found. Creating default .env configuration..."
    cat > .env << 'EOF'
NODE_ENV=development
APP_NAME="VoxStudio AI"
APP_URL=http://localhost:3000
API_URL=http://localhost:8000
NEXT_PUBLIC_API_URL=http://localhost:8000

# Database (Postgres container exposes 5432 as 5433 on the host)
DATABASE_URL="postgresql://voxstudio:voxstudio@localhost:5433/voxstudio?schema=public"

# Redis
REDIS_URL="redis://localhost:6379"

# JWT
JWT_SECRET="voxstudio-dev-jwt-secret-key-32-chars-long!"
JWT_ACCESS_EXPIRE_MINUTES=15
JWT_REFRESH_EXPIRE_DAYS=7

# Storage (MinIO/S3)
S3_ENDPOINT="http://localhost:9000"
S3_ACCESS_KEY="voxstudio"
S3_SECRET_KEY="voxstudio123"
S3_BUCKET="voxstudio"
S3_REGION="us-east-1"
S3_USE_SSL="false"

# AI Adapters (Using stubs for easy setup)
VOXCPM_ADAPTER=stub
WHISPER_ADAPTER=stub
TRANSLATION_ADAPTER=stub

# Workers
WORKER_CONCURRENCY=2

# Standalone VoxCPM Bot ONNX settings
VOXCPM_PORT=8100
VOXCPM_MODELS_DIR="./models/voxcpm2-onnx"
VOXCPM_DEVICE=cpu
EOF
    log_success "Created default .env file."
else
    log_success ".env file already exists."
fi

# Export all environment variables from .env
export $(grep -v '^#' .env | xargs)

# 3. Spin up Docker Infrastructure
log_info "Starting Docker Infrastructure (Postgres, Redis, MinIO)..."
docker compose -f infra/compose/docker-compose.yml up -d postgres redis minio minio-init

log_info "Waiting for PostgreSQL to be healthy..."
for i in {1..30}; do
    if docker exec voxstudio-postgres pg_isready -U voxstudio -d voxstudio >/dev/null 2>&1; then
        log_success "PostgreSQL is healthy and accepting connections."
        break
    fi
    if [ "$i" -eq 30 ]; then
        log_error "PostgreSQL did not start in time. Check Docker logs."
        exit 1
    fi
    sleep 1
done

# 4. Install Node Dependencies
log_info "Installing root Node.js dependencies..."
npm install

# 5. Database Schema Generation and Migration
log_info "Generating JS database clients and running migrations..."
npm run db:generate
npm run db:migrate
log_info "Seeding the database..."
npm run db:seed

# 6. Setup Python Virtual Environment for API
log_info "Setting up Python Virtual Environment for API backend..."
cd "$ROOT_DIR/apps/api"
if [ ! -d .venv ]; then
    $PYTHON_CMD -m venv .venv
    log_success "Created virtual environment for api."
fi
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -e ".[dev]"
cd "$ROOT_DIR"
log_info "Generating Python client for database..."
npm run db:generate:py

# 7. Setup Python Virtual Environment for Standalone AI/Bot
log_info "Setting up Python Virtual Environment for Standalone VoxCPM Bot..."
cd "$ROOT_DIR/apps/ai-voxcpm"
if [ ! -d .venv ]; then
    $PYTHON_CMD -m venv .venv
    log_success "Created virtual environment for ai-voxcpm."
fi
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt

# 8. Start All Services Concurrently
log_info "Starting services..."
BOT_PID=""

cleanup() {
    log_warning "\nShutting down VoxStudio AI services..."
    if [ -n "$BOT_PID" ]; then
        log_info "Stopping Standalone VoxCPM Bot (PID $BOT_PID)..."
        kill "$BOT_PID" 2>/dev/null || true
    fi
    log_success "All processes stopped cleanly."
}

# Intercept exits to clean up the standalone bot process
trap cleanup INT TERM EXIT

# Start Standalone AI Bot
log_info "Starting Standalone VoxCPM Bot on port 8100..."
cd "$ROOT_DIR/apps/ai-voxcpm"
source .venv/bin/activate
python main.py &
BOT_PID=$!
cd "$ROOT_DIR"

log_info "--------------------------------------------------"
log_info "  Frontend: http://localhost:3000"
log_info "  Backend API Docs: http://localhost:8000/docs"
log_info "  Standalone Bot: http://localhost:8100/health"
log_info "  MinIO Console: http://localhost:9001"
log_info "--------------------------------------------------"
log_info "Starting Frontend, API Backend, and Workers via Turbo dev..."

# Run turbo dev (foreground, will output all logs)
npm run dev
