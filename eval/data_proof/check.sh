#!/bin/sh
# Check all three sets. Exit code 0 only if every check passes.
D=$(cd "$(dirname "$0")" && pwd)
exec "$D/.venv/bin/python" -I -B "$D/scripts/check.py" "$(dirname "$D")"
