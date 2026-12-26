#!/bin/sh
# Reads the keys made by secrets.sh, then starts the app.
set -eu
key() { cat "/run/tradingdesk/$1"; }
export JWT_SECRET="${JWT_SECRET:-$(key jwt_secret)}"
export CRON_SECRET="${CRON_SECRET:-$(key cron_secret)}"
export DATABASE_URL="${DATABASE_URL:-postgresql://trading_app:$(key app_db_password)@db:5432/trading_db}"
export REDIS_URL="${REDIS_URL:-redis://:$(key redis_password)@redis:6379}"
exec node server.js
