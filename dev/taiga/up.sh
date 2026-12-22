#!/usr/bin/env bash
# Starts the throwaway Taiga, creates the demo admin and seeds ACME + DEMO. Safe to re-run.
set -euo pipefail
cd "$(dirname "$0")"
export TAIGA_PORT="${TAIGA_PORT:-9000}"
export TAIGA_USER="${TAIGA_USER:-admin}" TAIGA_PASS="${TAIGA_PASS:-orca-dev-only}"

docker compose up -d
until curl -sf -o /dev/null "http://localhost:${TAIGA_PORT}/api/v1/projects"; do sleep 1; done

docker compose exec -T -e U="$TAIGA_USER" -e P="$TAIGA_PASS" taiga-back python manage.py shell -c '
import os
from taiga.users.models import User
u, _ = User.objects.get_or_create(username=os.environ["U"], defaults={"email": "admin@example.com", "full_name": "Ada Admin"})
u.set_password(os.environ["P"]); u.is_active = u.is_superuser = u.is_staff = u.verified_email = True
u.save()' 2>/dev/null

node seed.mjs
echo "Taiga: http://localhost:${TAIGA_PORT}  user: ${TAIGA_USER}  password: ${TAIGA_PASS}"
