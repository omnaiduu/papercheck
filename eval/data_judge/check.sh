#!/bin/sh
# sh check.sh            run every check (exit 0 only if all pass)
# sh check.sh --corrupt  damage copies of the truth on purpose and show what is caught
D=$(cd "$(dirname "$0")" && pwd)
exec "$D/.venv/bin/python" -I -B "$D/scripts/check.py" "$D" "$@"
