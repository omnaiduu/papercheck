#!/bin/sh
# Rebuild all three sets (data_proof, data_pages, data_wrong). Run from anywhere: sh build.sh
set -eu
D=$(cd "$(dirname "$0")" && pwd); E=$(dirname "$D")
[ -x "$D/.venv/bin/python" ] || uv venv -q --python 3.13 "$D/.venv"
uv pip install -q --python "$D/.venv/bin/python" pillow==13.0.0 numpy==2.5.5 opencv-python-headless
PY="$D/.venv/bin/python"
"$PY" -B "$D/scripts/gen_proof.py" "$E/data_proof"
"$PY" -B "$D/scripts/gen_pages.py" "$E/data_pages"
"$PY" -B "$D/scripts/gen_wrong.py" "$E/data_wrong"
