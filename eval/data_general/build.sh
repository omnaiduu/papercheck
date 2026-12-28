#!/bin/sh
# Build both sets (data_general and data_tricks). Reads ../data (never writes there).
set -eu
D=$(cd "$(dirname "$0")" && pwd); T="$D/../data_tricks"; G="$D/scripts"
[ -x "$D/.venv/bin/python" ] || uv venv -q --python 3.13 "$D/.venv"
uv pip install -q --python "$D/.venv/bin/python" pillow==13.0.0 numpy==2.5.5
PY="$D/.venv/bin/python"
"$PY" -B "$G/gen.py" "$D"
node "$G/render.js" "$D"
"$PY" -B "$G/photo.py" "$D"
"$PY" -B "$T/scripts/gen.py" "$T"
node "$G/render.js" "$T"
"$PY" -B "$G/photo.py" "$T"
