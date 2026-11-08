#!/bin/sh
# Runs inside the "tests" container of docker-compose.test.yml.
# Everything the owner must send back is written to $TEST_RESULTS_DIR (./test_results on the host).
set -u
OUT="${TEST_RESULTS_DIR:-/results}"
mkdir -p "$OUT"
rm -f "$OUT"/*.txt "$OUT"/*.xml "$OUT"/*.json 2>/dev/null || true
trap 'chmod -R a+rwX "$OUT" 2>/dev/null || true' EXIT

if ! python manage.py wait_for_services --timeout 240 > "$OUT/wait_for_services.txt" 2>&1; then
  echo "RESULT: FAIL - services did not start (see wait_for_services.txt)" | tee "$OUT/summary.txt"
  exit 2
fi

python manage.py env_report > "$OUT/environment.txt" 2>&1 || true
# the worker must run one round against the migrated database without crashing
if python manage.py run_worker --once > "$OUT/worker_once.txt" 2>&1; then
  echo "worker --once: OK" >> "$OUT/worker_once.txt"
else
  echo "worker --once: FAILED" >> "$OUT/worker_once.txt"
fi

python -m pytest -v -ra --junitxml="$OUT/junit.xml" > "$OUT/pytest_output.txt" 2>&1
rc=$?

# frontend unit tests run in the frontend-tests container; wait for its exit code (max 5 min)
FRONT="$OUT/frontend"
for _ in $(seq 1 150); do
  [ -f "$FRONT/exit_code.txt" ] && break
  sleep 2
done
front_rc=$(cat "$FRONT/exit_code.txt" 2>/dev/null || echo "missing")
[ "$front_rc" = "0" ] || rc=1

python tests/summarize_junit.py "$OUT/junit.xml" "$FRONT/junit.xml" > "$OUT/summary.txt" 2>&1 \
  || echo "RESULT: FAIL - junit files missing (pytest exit code $rc)" > "$OUT/summary.txt"
echo "frontend vitest exit code: $front_rc" >> "$OUT/summary.txt"
echo "overall exit code: $rc" >> "$OUT/summary.txt"

echo "================ summary ================"
cat "$OUT/summary.txt"
exit $rc
