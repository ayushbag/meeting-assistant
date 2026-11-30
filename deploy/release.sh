#!/usr/bin/env bash
set -euo pipefail

log() {
    printf '[release] %s\n' "$*"
}

fail() {
    printf '[release] ERROR: %s\n' "$*" >&2
    exit 1
}

# Shared deploy variables can live outside the repository. Explicit arguments
# and exported environment variables take precedence.
if [[ -n "${SHARED_ENV_DIR:-}" && -f "$SHARED_ENV_DIR/deploy.env" ]]; then
    # shellcheck disable=SC1091
    set -a
    source "$SHARED_ENV_DIR/deploy.env"
    set +a
fi

TAG="${1:-${DEPLOY_TAG:-}}"
REPO_DIR="${REPO_DIR:-}"
RELEASES_DIR="${RELEASES_DIR:-}"
CURRENT_LINK="${CURRENT_LINK:-}"
SHARED_ENV_DIR="${SHARED_ENV_DIR:-}"
API_ORIGIN="${API_ORIGIN:-http://127.0.0.1:3000}"
HEALTH_READY_URL="${HEALTH_READY_URL:-$API_ORIGIN/health/ready}"
PM2_API_NAME="${PM2_API_NAME:-meetinglens-api}"
PM2_WORKER_NAME="${PM2_WORKER_NAME:-meetinglens-worker}"
HEALTH_ATTEMPTS="${HEALTH_ATTEMPTS:-30}"
HEALTH_INTERVAL_SECONDS="${HEALTH_INTERVAL_SECONDS:-2}"

[[ -n "$TAG" ]] || fail 'provide a tag: bash deploy/release.sh v1.0.0'
[[ -n "$REPO_DIR" ]] || fail 'REPO_DIR is required'
[[ -n "$RELEASES_DIR" ]] || fail 'RELEASES_DIR is required'
[[ -n "$CURRENT_LINK" ]] || fail 'CURRENT_LINK is required'
[[ -n "$SHARED_ENV_DIR" ]] || fail 'SHARED_ENV_DIR is required'

for cmd in git pnpm pm2 curl tar ln date; do
    command -v "$cmd" >/dev/null 2>&1 || fail "required command not found: $cmd"
done

[[ -d "$REPO_DIR" ]] || fail "REPO_DIR does not exist: $REPO_DIR"

if ! git -C "$REPO_DIR" rev-parse -q --verify "refs/tags/$TAG" >/dev/null &&
    ! git -C "$REPO_DIR" rev-parse -q --verify "$TAG^{commit}" >/dev/null; then
    fail "tag or commit not found in $REPO_DIR: $TAG"
fi

mkdir -p "$RELEASES_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
NEW_RELEASE="$RELEASES_DIR/$STAMP"
mkdir -p "$NEW_RELEASE"

log "creating release $NEW_RELEASE from $TAG"
git -C "$REPO_DIR" archive "$TAG" | tar -x -C "$NEW_RELEASE"

ENV_FILES=(
    'apps/api/.env'
    'apps/worker/.env'
    'apps/web/.env'
    'packages/db/.env'
    'packages/storage/.env'
)

for rel in "${ENV_FILES[@]}"; do
    src="$SHARED_ENV_DIR/$rel"
    dst="$NEW_RELEASE/$rel"
    if [[ -f "$src" ]]; then
        mkdir -p "$(dirname "$dst")"
        ln -sfn "$src" "$dst"
    else
        log "warning: shared env file missing: $src"
    fi
done

[[ -f "$NEW_RELEASE/apps/api/.env" ]] || fail 'missing apps/api/.env in shared env directory'
[[ -f "$NEW_RELEASE/apps/worker/.env" ]] || fail 'missing apps/worker/.env in shared env directory'

PREVIOUS_TARGET=''
if [[ -L "$CURRENT_LINK" ]]; then
    PREVIOUS_TARGET="$(readlink "$CURRENT_LINK")"
fi

start_or_reload() {
    local name="$1"
    local script="$2"
    local cwd="$3"

    if pm2 describe "$name" >/dev/null 2>&1; then
        pm2 reload "$name" --update-env
    else
        pm2 start "$script" --name "$name" --cwd "$cwd"
    fi
}

rollback() {
    log 'rolling back to the previous release'
    if [[ -n "$PREVIOUS_TARGET" ]]; then
        ln -sfn "$PREVIOUS_TARGET" "$CURRENT_LINK"
        start_or_reload "$PM2_API_NAME" "$CURRENT_LINK/apps/api/dist/src/index.js" "$CURRENT_LINK/apps/api"
        start_or_reload "$PM2_WORKER_NAME" "$CURRENT_LINK/apps/worker/dist/src/index.js" "$CURRENT_LINK/apps/worker"
    else
        pm2 delete "$PM2_API_NAME" >/dev/null 2>&1 || true
        pm2 delete "$PM2_WORKER_NAME" >/dev/null 2>&1 || true
    fi
}

log 'installing, generating, migrating, and building'
cd "$NEW_RELEASE"
pnpm install --frozen-lockfile
pnpm generate
pnpm --filter @repo/db migrate:diff
pnpm --filter @repo/db migrate:deploy
pnpm build

log "switching $CURRENT_LINK to $NEW_RELEASE"
ln -sfn "$NEW_RELEASE" "$CURRENT_LINK"
start_or_reload "$PM2_API_NAME" "$CURRENT_LINK/apps/api/dist/src/index.js" "$CURRENT_LINK/apps/api"
start_or_reload "$PM2_WORKER_NAME" "$CURRENT_LINK/apps/worker/dist/src/index.js" "$CURRENT_LINK/apps/worker"

log "checking $HEALTH_READY_URL"
HEALTH_OK=0
for ((i = 1; i <= HEALTH_ATTEMPTS; i++)); do
    if curl -fsS --max-time 3 "$HEALTH_READY_URL" >/dev/null; then
        HEALTH_OK=1
        break
    fi
    sleep "$HEALTH_INTERVAL_SECONDS"
done

if [[ "$HEALTH_OK" -ne 1 ]]; then
    log 'health gate failed'
    rollback || log 'rollback command failed; inspect PM2 and the release symlink manually'
    fail "release $TAG failed; previous release restored"
fi

log "release $TAG is live at $NEW_RELEASE"
log 'record this result in documentation/deployment-log.md'
