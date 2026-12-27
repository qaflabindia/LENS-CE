#!/usr/bin/env bash
# Writes LIXEDIN_SSO_SECRET and LIXEDIN_SYNC_SECRET to the compose .env when they
# are missing or still a published placeholder. Existing values are kept.
# Usage: bash scripts/ensure-lixedin-secrets.sh [path/to/.env]
set -euo pipefail

ENV_PATH="${1:-$(cd "$(dirname "$0")/.." && pwd)/.env}"
umask 077
touch "$ENV_PATH"

for KEY in LIXEDIN_SSO_SECRET LIXEDIN_SYNC_SECRET; do
    CURRENT="$(sed -n "s/^${KEY}=//p" "$ENV_PATH" | tail -n 1 | tr -d "\"'")"
    case "$CURRENT" in
        ""|change_me*|lixedin-sso-dev-secret*|lixedin-sync-dev-secret*) ;;
        *) continue ;;
    esac
    SECRET="$(openssl rand -hex 32)"
    TMP="$(mktemp "${ENV_PATH}.XXXXXX")"
    sed "/^${KEY}=/d" "$ENV_PATH" > "$TMP"
    [[ -s "$TMP" && -n "$(tail -c 1 "$TMP")" ]] && echo >> "$TMP"
    echo "${KEY}=${SECRET}" >> "$TMP"
    mv "$TMP" "$ENV_PATH"
    echo "Generated ${KEY} in ${ENV_PATH}"
done
