#!/usr/bin/env bash
# Download OpenBMB VoxCPM2 weights via ModelScope (works when HuggingFace is blocked).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
TARGET="${VOXCPM_LOCAL_DIR:-$ROOT/pretrained_models/VoxCPM2}"
PYTHON="${ROOT}/.venv/bin/python"

mkdir -p "$TARGET"

if [[ ! -x "$PYTHON" ]]; then
  echo "Missing venv at $ROOT/.venv — create it first (run.sh or python -m venv .venv)"
  exit 1
fi

"$PYTHON" -m pip install -U "modelscope>=1.20.0" "voxcpm>=2.0.3" "soundfile>=0.12.0"

echo "Downloading OpenBMB/VoxCPM2 → $TARGET"
"$PYTHON" - <<PY
from modelscope import snapshot_download
import os
target = os.environ.get("VOXCPM_LOCAL_DIR", r"$TARGET")
path = snapshot_download("OpenBMB/VoxCPM2", local_dir=target)
print("Downloaded to:", path)
PY

echo "Done. Set in root .env:"
echo "  VOXCPM_ADAPTER=remote"
echo "  VOXCPM_SERVICE_URL=http://localhost:8100"
echo "  VOXCPM_LOCAL_DIR=$TARGET"
echo "  VOXCPM_DEVICE=auto"
