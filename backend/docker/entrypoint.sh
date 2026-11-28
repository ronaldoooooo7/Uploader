#!/bin/sh
# web    : migrate, create first admin + bucket, then gunicorn
# worker : periodic jobs (stalled / expired uploads)
# other  : run the given command
set -e

case "${1:-web}" in
  web)
    python manage.py wait_for_services
    python manage.py migrate --noinput
    if [ "${CREDENTIAL_DATA_SOURCE:-sample}" = sample ]; then
      python manage.py seed_audit_sample
    fi
    python manage.py ensure_admin
    python manage.py ensure_bucket
    python manage.py collectstatic --noinput --verbosity 0
    exec gunicorn config.wsgi:application \
      --bind 0.0.0.0:8000 \
      --workers "${GUNICORN_WORKERS:-3}" \
      --timeout "${GUNICORN_TIMEOUT_SECONDS:-60}" \
      --access-logfile - \
      --error-logfile -
    ;;
  worker)
    python manage.py wait_for_services
    exec python manage.py run_worker
    ;;
  *)
    exec "$@"
    ;;
esac
