#!/bin/sh
# Rebuild everything. Downloads the VisA pictures into downloads/ the first time.  sh build.sh
set -eu
D=$(cd "$(dirname "$0")" && pwd)
[ -x "$D/.venv/bin/python" ] || uv venv -q --python 3.13 "$D/.venv"
uv pip install -q --python "$D/.venv/bin/python" pillow==13.0.0 numpy==2.5.5
PY="$D/.venv/bin/python"
"$PY" -B "$D/scripts/fetch.py" "$D"
"$PY" -B "$D/scripts/gen.py" "$D"
node "$D/scripts/render.js" "$D"
"$PY" -B "$D/scripts/photo.py" "$D"
"$PY" -B "$D/scripts/human.py" "$D"
