#!/usr/bin/env bash
# Guard destructive dist/ deletion while a live Lattice server or daemon is running.
# Usage:
#   bash scripts/guard-live-dist.sh clean [--force]
#   bash scripts/guard-live-dist.sh build:unsafe [--force]
set -euo pipefail

MODE="${1:-check}"
shift || true

FORCE=false
for arg in "$@"; do
  if [[ "$arg" == "--force" ]]; then
    FORCE=true
  fi
done

if [[ "$FORCE" != "true" ]]; then
  CONFIG_DIR="${LATTICE_CONFIG_DIR:-$HOME/.lattice-app}"
  DAEMON_SOCK="${LATTICE_DAEMON_SOCKET:-$CONFIG_DIR/daemon.sock}"
  SERVER_PID_FILE="$CONFIG_DIR/server.pid"

  if [[ -S "$DAEMON_SOCK" ]]; then
    echo "Refusing destructive dist/ operation: live Lattice daemon socket detected at $DAEMON_SOCK." >&2
    echo "Use 'pnpm build' or 'pnpm deploy' (atomic staging), or pass --force to override." >&2
    exit 1
  fi

  if [[ -f "$SERVER_PID_FILE" ]]; then
    pid="$(cat "$SERVER_PID_FILE" 2>/dev/null || true)"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      echo "Refusing destructive dist/ operation: live Lattice server process (PID $pid) detected." >&2
      echo "Use 'pnpm build' or 'pnpm deploy' (atomic staging), or pass --force to override." >&2
      exit 1
    fi
  fi
fi

case "$MODE" in
  check)
    exit 0
    ;;
  clean)
    rm -rf dist dist-staging dist-old
    ;;
  build:unsafe)
    npm run lint && rm -rf dist && NODE_ENV=production npm run build:web && tsc && tsc-alias && npm run build:daemon
    ;;
  *)
    echo "Unknown guard mode: $MODE" >&2
    exit 2
    ;;
esac
