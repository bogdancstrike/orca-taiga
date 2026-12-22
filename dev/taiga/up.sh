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
people = [(os.environ["U"], "admin", "Ada Admin", "#cf9c28"), ("bo", "bo", "Bo Rivera", "#3f8fbf"), ("chen", "chen", "Chen Wu", "#8a63b8")]
for login, mail, name, color in people:
    u, _ = User.objects.get_or_create(username=login, defaults={"email": mail + "@example.com", "full_name": name})
    u.set_password(os.environ["P"]); u.color = color; u.is_active = u.verified_email = True
    if mail == "admin": u.is_superuser = u.is_staff = True
    u.save()' 2>/dev/null

node seed.mjs
docker compose exec -T taiga-back python manage.py shell -c '
from taiga.projects.models import Membership, Project
from taiga.users.models import User
for p in Project.objects.filter(name__in=["ACME", "DEMO"]):
    for login in ("bo", "chen"):
        Membership.objects.get_or_create(project=p, user=User.objects.get(username=login), defaults={"role": p.roles.get(slug="front")})' 2>/dev/null
node seed.mjs team
echo "Taiga: http://localhost:${TAIGA_PORT}  user: ${TAIGA_USER}  password: ${TAIGA_PASS}"
