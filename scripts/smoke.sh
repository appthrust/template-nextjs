#!/usr/bin/env bash
set -euo pipefail

# Exercise startup without the connections injected by Platform.
while IFS= read -r variable; do
  case "$variable" in
    PLATFORM_*|APP_ACCESS_*|APTH_*|DATABASE_URL) unset "$variable" ;;
  esac
done < <(compgen -e)
export NEXT_TELEMETRY_DISABLED=1

npm run build

port="${SMOKE_PORT:-3000}"
server_log=$(mktemp)
response_headers=$(mktemp)
server_pid=""
fixture_dir=""
created_site=false
cleanup() {
  status=$?
  trap - EXIT
  if [[ -n "$server_pid" ]]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
  if (( status != 0 )); then
    cat "$server_log" >&2
  fi
  if [[ -n "$fixture_dir" ]]; then rm -rf -- "$fixture_dir"; fi
  if [[ "$created_site" == true ]]; then rmdir site; fi
  rm -f "$server_log" "$response_headers"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

start_server() {
  : > "$server_log"
  NODE_ENV=production HOSTNAME=127.0.0.1 PORT="$port" \
    node .next/standalone/server.js >"$server_log" 2>&1 &
  server_pid=$!

  # Wait for this server's readiness, not a different process using the port.
  ready=false
  for ((attempt = 0; attempt < 30; attempt++)); do
    if ! kill -0 "$server_pid" 2>/dev/null; then
      echo "Smoke server exited before becoming ready." >&2
      exit 1
    fi
    if grep -q 'Ready in' "$server_log"; then
      ready=true
      break
    fi
    sleep 1
  done
  if [[ "$ready" != true ]]; then
    echo "Smoke server did not become ready within 30 seconds." >&2
    exit 1
  fi
}

start_server

health_status=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' \
  --connect-timeout 2 --max-time 10 "http://127.0.0.1:$port/healthz")
echo "GET /healthz -> $health_status"
if [[ "$health_status" != 200 ]]; then
  echo "Expected GET /healthz to return 200." >&2
  exit 1
fi

# Do not follow redirects: an unauthenticated app may redirect or return 401.
root_status=$(curl --silent --show-error --output /dev/null --dump-header "$response_headers" --write-out '%{http_code}' \
  --connect-timeout 2 --max-time 10 "http://127.0.0.1:$port/")
echo "GET / -> $root_status"
case "$root_status" in
  200|3[0-9][0-9]|401|403) ;;
  503)
    if ! grep -Eiq '^x-appthrust-access:[[:space:]]*unavailable[[:space:]]*$' "$response_headers"; then
      echo "GET / returned 503 without the deliberate app-access unavailable marker." >&2
      exit 1
    fi
    ;;
  *)
    echo "Expected GET / to return 200/3xx/401/403, or a marked app-access 503." >&2
    exit 1
    ;;
esac

# Keep the original no-site smoke above, then build a real traced fixture.
kill "$server_pid"
wait "$server_pid" || true
server_pid=""
if [[ -L site || ( -e site && ! -d site ) ]]; then
  echo "site must be a directory, not a symlink or another file type." >&2
  exit 1
fi
if [[ ! -d site ]]; then
  mkdir site
  created_site=true
fi
fixture_dir=$(mktemp -d site/smoke-static-XXXXXX)
mkdir "$fixture_dir/dir"
printf 'Guarded static fixture\n' > "$fixture_dir/asset.txt"
printf '<h1>Guarded nested index</h1>\n' > "$fixture_dir/dir/index.html"
npm run build

# Prove tracing, not a post-build copy: server.js reads these under its own cwd.
ls -l ".next/standalone/$fixture_dir/asset.txt" ".next/standalone/$fixture_dir/dir/index.html"
start_server
for path in "/${fixture_dir#site/}/asset.txt" "/${fixture_dir#site/}/dir"; do
  status=$(curl --silent --show-error --output /dev/null --dump-header "$response_headers" --write-out '%{http_code}' \
    --connect-timeout 2 --max-time 10 "http://127.0.0.1:$port$path")
  echo "GET $path -> $status"
  if [[ "$status" != 503 ]] || ! grep -Eiq '^x-appthrust-access:[[:space:]]*unavailable[[:space:]]*$' "$response_headers"; then
    echo "A site file without platform configuration must return the marked access-unavailable 503, never 200." >&2
    exit 1
  fi
done
