#!/bin/sh
# Brings the database to the current version. Runs on every start and does nothing when it is up to date.
set -eu
# no usage ping and no update check from the database tool
export CHECKPOINT_DISABLE=1 DO_NOT_TRACK=1
export DATABASE_URL="postgresql://postgres:$(cat /run/tradingdesk/postgres_password)@db:5432/trading_db"
exec node node_modules/prisma/build/index.js migrate deploy
