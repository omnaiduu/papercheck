#!/bin/sh
# Run every check. Exit code 0 only if all that ran pass.
# The ready-made sets are not in the repository; they are checked only after build.sh has fetched them.
D=$(cd "$(dirname "$0")" && pwd)
PY="$D/.venv/bin/python"
if [ ! -x "$PY" ]; then
  uv venv -q --python 3.13 "$D/.venv" || exit 1
  uv pip install -q --python "$PY" pillow==13.0.0 numpy==2.5.5 pyarrow==22.0.0 || exit 1
fi
rc=0
"$PY" -I -B "$D/scripts/check.py" "$D" || rc=1
if [ -d "$D/ready" ]; then
  "$PY" -I -B "$D/scripts/check_ready.py" "$D" || rc=1
else
  echo "SKIPPED: ready-made sets (not fetched; run build.sh first)"
fi
exit $rc
