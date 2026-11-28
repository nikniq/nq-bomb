#!/usr/bin/env bash
# deploy.sh — zero-fuss deploys for NQ Bomb with maintenance mode, backups and rollback.
#
# Usage: ./deploy.sh [command] [options]
#   (no command) | deploy [branch]   Deploy origin/<branch> (default: main)
#   rollback                         Return to the commit before the last deploy
#   migrate                          Back up the database and run pending migrations only
#   down [message]                   Enable maintenance mode
#   up                               Disable maintenance mode
#   status                           Show deploy history and app status
#   help                             Show this help
#
# Options (env vars):
#   SKIP_MIGRATE=1   don't run migrations     SKIP_BACKUP=1  don't back up the database
#   FORCE=1          deploy even if the working tree has local changes
#   HEALTH_URL=...   URL to check after deploy (default: APP_URL from .env)
#   PHP=..., COMPOSER=...  binaries to use
set -Eeuo pipefail   # -E: ERR trap also fires inside functions
cd "$(dirname "$0")"

PHP="${PHP:-php}"
COMPOSER="${COMPOSER:-composer}"
LOG_DIR=storage/logs
HISTORY="$LOG_DIR/deploys.log"
BACKUP_DIR=storage/backups
LOCK=storage/framework/deploy.lock
mkdir -p "$LOG_DIR" "$BACKUP_DIR" storage/framework

c_bold=$'\e[1m'; c_green=$'\e[32m'; c_yellow=$'\e[33m'; c_red=$'\e[31m'; c_off=$'\e[0m'
[[ -t 1 ]] || { c_bold=; c_green=; c_yellow=; c_red=; c_off=; }
step() { echo "${c_bold}==>${c_off} $*"; }
warn() { echo "${c_yellow}!!${c_off} $*"; }
die()  { echo "${c_red}✗ $*${c_off}" >&2; exit 1; }
artisan() { $PHP artisan "$@" --no-interaction; }
env_val() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"' || true; }

has_vendor() { [[ -f vendor/autoload.php ]]; }

maintenance_down() {
    has_vendor || { echo "   (first install: no vendor/ yet, skipping maintenance mode)"; return 0; }
    local secret
    secret=$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')
    artisan down --retry=60 --refresh=15 --secret="$secret" >/dev/null || true
    echo "$secret" > storage/framework/maintenance-secret
    echo "   Maintenance on. Bypass: $(env_val APP_URL)/$secret"
}
maintenance_up() { has_vendor && { artisan up >/dev/null || true; }; rm -f storage/framework/maintenance-secret; }

acquire_lock() {
    if [[ -f $LOCK ]] && kill -0 "$(cat "$LOCK")" 2>/dev/null; then
        die "Another deploy is running (pid $(cat "$LOCK"))."
    fi
    echo $$ > "$LOCK"
}

backup_database() {
    [[ ${SKIP_BACKUP:-0} == 1 ]] && return
    local stamp; stamp=$(date +%Y%m%d-%H%M%S)
    case "$(env_val DB_CONNECTION)" in
        sqlite)
            local db; db=$(env_val DB_DATABASE); db=${db:-database/database.sqlite}
            if [[ -s $db ]]; then
                if command -v sqlite3 >/dev/null; then sqlite3 "$db" ".backup '$BACKUP_DIR/db-$stamp.sqlite'"; else cp "$db" "$BACKUP_DIR/db-$stamp.sqlite"; fi
                gzip "$BACKUP_DIR/db-$stamp.sqlite"
                echo "   Backed up $db → $BACKUP_DIR/db-$stamp.sqlite.gz"
            fi ;;
        mysql|mariadb)
            if command -v mysqldump >/dev/null; then
                MYSQL_PWD="$(env_val DB_PASSWORD)" mysqldump -h "$(env_val DB_HOST)" -P "$(env_val DB_PORT)" -u "$(env_val DB_USERNAME)" \
                    --single-transaction --quick "$(env_val DB_DATABASE)" | gzip > "$BACKUP_DIR/db-$stamp.sql.gz"
                echo "   Backed up MySQL → $BACKUP_DIR/db-$stamp.sql.gz"
            else
                warn "mysqldump not found; skipping backup"
            fi ;;
    esac
    # keep the 10 most recent backups
    { ls -1t "$BACKUP_DIR"/db-* 2>/dev/null || true; } | tail -n +11 | while read -r f; do rm -f "$f"; done
}

health_check() {
    local url="${HEALTH_URL:-$(env_val APP_URL)}"
    [[ -z $url ]] && { warn "No APP_URL/HEALTH_URL; skipping health check"; return 0; }
    command -v curl >/dev/null || { warn "curl not found; skipping health check"; return 0; }
    local code
    for attempt in 1 2 3; do
        code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$url/up" || echo 000)
        [[ $code == 200 ]] && { echo "   $url/up → 200 OK"; return 0; }
        sleep 2
    done
    echo "   $url/up → $code"
    return 1
}

install_and_migrate() {
    step "Installing PHP dependencies"
    $COMPOSER install --no-dev --prefer-dist --optimize-autoloader --no-interaction --no-progress

    if [[ ! -f .env ]]; then
        cp .env.example .env
        artisan key:generate --force
        warn "Created .env from .env.example — review APP_URL, APP_ENV=production, APP_DEBUG=false and OAuth keys."
    fi
    grep -q '^APP_KEY=$' .env && artisan key:generate --force

    ./cx.sh perms >/dev/null
    if [[ $(env_val DB_CONNECTION) == sqlite ]]; then
        local db; db=$(env_val DB_DATABASE); db=${db:-database/database.sqlite}
        [[ -f $db ]] || touch "$db"
    fi

    if [[ ${SKIP_MIGRATE:-0} != 1 ]]; then
        step "Backing up database"; backup_database
        step "Running migrations"; artisan migrate --force
    fi

    step "Rebuilding caches"
    ./cx.sh cache >/dev/null
}

record() { echo "$(date '+%F %T') $1 $(git rev-parse --short HEAD) ${2:-}" >> "$HISTORY"; }

cmd_deploy() {
    local branch="${1:-main}"
    acquire_lock
    [[ -n "$(git status --porcelain --untracked-files=no)" && ${FORCE:-0} != 1 ]] &&
        die "Working tree has local changes (they would be lost). Commit/stash them or run with FORCE=1."

    local previous; previous=$(git rev-parse HEAD)
    step "Fetching origin/$branch"
    git fetch --prune origin "$branch"
    local target; target=$(git rev-parse "origin/$branch")
    if [[ $previous == "$target" && ${FORCE:-0} != 1 ]]; then
        echo "   Already at $(git rev-parse --short HEAD); refreshing caches only."
        ./cx.sh cache >/dev/null
        rm -f "$LOCK"; return
    fi
    echo "   $(git rev-parse --short "$previous") → $(git rev-parse --short "$target")"
    git --no-pager log --oneline "$previous..$target" | head -10 | sed 's/^/     /'

    step "Maintenance mode on"; maintenance_down
    trap 'echo; warn "Deploy failed — rolling back to $(git rev-parse --short '"$previous"')"; git reset -q --hard '"$previous"'; ./cx.sh cache >/dev/null 2>&1 || true; maintenance_up; record FAILED "$branch"; rm -f "$LOCK"' ERR

    git reset -q --hard "$target"
    echo "$previous" > storage/framework/previous-release
    install_and_migrate

    step "Maintenance mode off"; maintenance_up
    trap - ERR

    step "Health check"
    if ! health_check; then
        warn "Health check failed. Inspect with ./cx.sh status, or undo with ./deploy.sh rollback"
        record UNHEALTHY "$branch"; rm -f "$LOCK"; exit 1
    fi
    record DEPLOYED "$branch"
    rm -f "$LOCK"
    echo "${c_green}✓ Deployed $(git rev-parse --short HEAD) ($branch)${c_off}"
}

cmd_rollback() {
    acquire_lock
    local previous
    previous=$(cat storage/framework/previous-release 2>/dev/null || git rev-parse HEAD~1)
    step "Rolling back $(git rev-parse --short HEAD) → $(git rev-parse --short "$previous")"
    warn "Database migrations are NOT reversed automatically. Restore from $BACKUP_DIR if needed."
    maintenance_down
    trap 'maintenance_up; rm -f "$LOCK"' EXIT
    git reset -q --hard "$previous"
    SKIP_MIGRATE=1 install_and_migrate
    record ROLLBACK
    echo "${c_green}✓ Rolled back to $(git rev-parse --short HEAD)${c_off}"
}

cmd_migrate() {
    acquire_lock
    trap 'rm -f "$LOCK"' EXIT
    has_vendor || die "vendor/ missing — run ./deploy.sh first."
    if [[ $(env_val DB_CONNECTION) == sqlite ]]; then
        local db; db=$(env_val DB_DATABASE); db=${db:-database/database.sqlite}
        [[ -f $db ]] || touch "$db"
    fi
    step "Pending migrations"; artisan migrate:status | grep -i pending | sed 's/^/   /' || echo "   none"
    step "Backing up database"; backup_database
    step "Running migrations"; artisan migrate --force
    ./cx.sh cache >/dev/null
    record MIGRATED
    echo "${c_green}✓ Migrations complete${c_off}"
}

case "${1:-deploy}" in
    deploy)   shift || true; cmd_deploy "${1:-main}" ;;
    rollback) cmd_rollback ;;
    migrate)  cmd_migrate ;;
    down)     shift; maintenance_down "${1:-}" ;;
    up)       maintenance_up; echo "Site is live." ;;
    status)   step "Recent deploys"; tail -10 "$HISTORY" 2>/dev/null | sed 's/^/   /' || echo "   none"; ./cx.sh status ;;
    help|-h|--help) sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//' ;;
    -*)       die "Unknown option $1 (see ./deploy.sh help)" ;;
    *)        cmd_deploy "$1" ;;   # ./deploy.sh <branch>
esac
