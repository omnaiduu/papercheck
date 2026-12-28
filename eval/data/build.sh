#!/bin/sh
# Rebuild everything (own sets + ready-made sets). Run from anywhere: sh build.sh
set -eu
D=$(cd "$(dirname "$0")" && pwd)
[ -x "$D/.venv/bin/python" ] || uv venv -q --python 3.13 "$D/.venv"
uv pip install -q --python "$D/.venv/bin/python" pillow==13.0.0 numpy==2.5.5 pyarrow==22.0.0
PY="$D/.venv/bin/python"
"$PY" -B "$D/scripts/gen.py" "$D"
node "$D/scripts/render.js" "$D"
"$PY" -B "$D/scripts/photo.py" "$D"
"$PY" -I -B "$D/scripts/ready.py" "$D"
