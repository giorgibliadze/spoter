#!/bin/sh
set -eu
cd "$(dirname "$0")"
export MPLCONFIGDIR="${TMPDIR:-/tmp}/sightlines-matplotlib"
exec .venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8765
