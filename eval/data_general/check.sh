#!/bin/sh
# Check both sets. Exit code 0 only if every check passes and every planted error is caught.
D=$(cd "$(dirname "$0")" && pwd)
exec "$D/.venv/bin/python" -I -B "$D/scripts/check.py" "$D/.."
