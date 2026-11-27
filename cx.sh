#!/usr/bin/env bash
# cx.sh — cache & maintenance helper for NQ Bomb.
#
# Usage: ./cx.sh [command]
#   clear       Clear all Laravel caches (default)
#   cache       Clear, then rebuild config/route/view/event caches (production)
#   logs        Rotate storage/logs/laravel.log (keeps 5 gzipped copies)
#   sessions    Delete expired file sessions older than the session lifetime
#   perms       Fix storage/ and bootstrap/cache permissions
#   status      Show app health: versions, env, caches, disk, DB, last errors
#   all         clear + perms + sessions + logs + cache
#   help        Show this help
set -euo pipefail
cd "$(dirname "$0")"

PHP="${PHP:-php}"
cmd="${1:-clear}"

c_bold=$'\e[1m'; c_green=$'\e[32m'; c_yellow=$'\e[33m'; c_red=$'\e[31m'; c_off=$'\e[0m'
[[ -t 1 ]] || { c_bold=; c_green=; c_yellow=; c_red=; c_off=; }
step() { echo "${c_bold}==>${c_off} $*"; }
ok()   { echo "    ${c_green}✓${c_off} $*"; }
warn() { echo "    ${c_yellow}!${c_off} $*"; }
fail() { echo "    ${c_red}✗${c_off} $*"; }

artisan() { $PHP artisan "$@" --no-interaction; }

do_clear() {
    step "Clearing caches"
    artisan optimize:clear >/dev/null
    rm -f bootstrap/cache/config.php bootstrap/cache/routes-*.php bootstrap/cache/events.php
    ok "config, routes, views, events, compiled, cache store"
}

do_cache() {
    do_clear
    step "Rebuilding caches"
    artisan optimize >/dev/null
    ok "config, routes, events, views cached"
}

do_perms() {
    step "Fixing permissions"
    mkdir -p storage/framework/{cache/data,sessions,views} storage/logs bootstrap/cache
    chmod -R ug+rwX storage bootstrap/cache
    [[ -f database/database.sqlite ]] && chmod ug+rw database/database.sqlite database
    ok "storage/, bootstrap/cache writable"
}

do_sessions() {
    step "Pruning expired file sessions"
    local lifetime
    lifetime=$($PHP -r 'require "vendor/autoload.php"; $a = require "bootstrap/app.php"; $a->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap(); echo (int) config("session.lifetime");' 2>/dev/null || echo 120)
    local before after
    before=$(find storage/framework/sessions -type f ! -name .gitignore 2>/dev/null | wc -l | tr -d ' ')
    find storage/framework/sessions -type f ! -name .gitignore -mmin +"$lifetime" -delete 2>/dev/null || true
    after=$(find storage/framework/sessions -type f ! -name .gitignore 2>/dev/null | wc -l | tr -d ' ')
    ok "removed $((before - after)) of $before session files (older than ${lifetime}m)"
}

do_logs() {
    step "Rotating logs"
    local log=storage/logs/laravel.log
    if [[ -s $log ]]; then
        for i in 4 3 2 1; do [[ -f $log.$i.gz ]] && mv "$log.$i.gz" "$log.$((i + 1)).gz"; done
        gzip -c "$log" > "$log.1.gz" && : > "$log"
        rm -f "$log.6.gz"
        ok "laravel.log rotated ($(du -h "$log.1.gz" | cut -f1) compressed)"
    else
        ok "nothing to rotate"
    fi
}

do_status() {
    step "Versions"
    echo "    PHP     $($PHP -r 'echo PHP_VERSION;')"
    echo "    Laravel $(artisan --version | awk '{print $NF}')"
    echo "    Commit  $(git rev-parse --short HEAD 2>/dev/null || echo n/a) ($(git log -1 --format=%cr 2>/dev/null || echo ?))"

    step "Environment"
    if [[ -f .env ]]; then
        for k in APP_ENV APP_DEBUG APP_URL DB_CONNECTION SESSION_DRIVER CACHE_STORE; do
            printf '    %-15s %s\n' "$k" "$(grep -E "^$k=" .env | cut -d= -f2- || true)"
        done
        grep -q '^APP_DEBUG=true' .env && grep -q '^APP_ENV=production' .env && warn "APP_DEBUG=true in production!"
        grep -q '^APP_KEY=$' .env && fail "APP_KEY is empty — run: php artisan key:generate"
        for p in GOOGLE NIKNIQ; do
            grep -qE "^${p}_CLIENT_ID=.+" .env && ok "$p OAuth configured" || warn "$p OAuth not configured"
        done
    else
        fail ".env missing"
    fi

    step "State"
    [[ -f storage/framework/down ]] && warn "MAINTENANCE MODE IS ON (./deploy.sh up to disable)" || ok "site is live"
    [[ -f bootstrap/cache/config.php ]] && ok "config cached" || warn "config not cached (./cx.sh cache)"
    [[ -w storage/logs && -w bootstrap/cache ]] && ok "storage writable" || fail "storage not writable (./cx.sh perms)"
    if artisan migrate:status >/dev/null 2>&1; then
        local pending
        pending=$(artisan migrate:status 2>/dev/null | grep -c Pending || true)
        [[ $pending -eq 0 ]] && ok "database reachable, migrations up to date" || warn "$pending pending migration(s)"
    else
        fail "database unreachable"
    fi

    step "Disk"
    echo "    $(df -h . | awk 'NR==2 {print $4" free of "$2" ("$5" used)"}')"
    echo "    storage/ $(du -sh storage 2>/dev/null | cut -f1), logs $(du -sh storage/logs 2>/dev/null | cut -f1)"

    step "Recent errors (last 5)"
    if [[ -s storage/logs/laravel.log ]]; then
        grep -E '^\[[0-9-]+ [0-9:]+\] [a-z]+\.(ERROR|CRITICAL|ALERT|EMERGENCY)' storage/logs/laravel.log | tail -5 | cut -c1-160 | sed 's/^/    /' || true
    else
        ok "no log entries"
    fi
}

case "$cmd" in
    clear)    do_clear ;;
    cache)    do_cache ;;
    logs)     do_logs ;;
    sessions) do_sessions ;;
    perms)    do_perms ;;
    status)   do_status ;;
    all)      do_clear; do_perms; do_sessions; do_logs; do_cache ;;
    --cache)  do_cache ;;  # backwards compatible
    help|-h|--help) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//' ;;
    *) echo "Unknown command: $cmd"; sed -n '4,13p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
echo "${c_green}Done.${c_off}"
