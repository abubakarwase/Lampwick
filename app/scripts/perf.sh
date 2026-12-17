#!/usr/bin/env bash
set -euo pipefail

AUTO=0
for arg in "$@"; do
  case "$arg" in
    --auto) AUTO=1 ;;
    -h|--help)
      echo "Usage: $0 [--auto]"
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      exit 1
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="${APP:-$SCRIPT_DIR/../src-tauri/target/release/bundle/macos/Lampwick.app}"

if [ ! -d "$APP" ]; then
  echo "App bundle not found: $APP" >&2
  echo "Run 'cd app && pnpm tauri build' first." >&2
  exit 1
fi

bins=()
for f in "$APP/Contents/MacOS/"*; do
  if [ -f "$f" ]; then
    bins+=("$f")
  fi
done

if [ "${#bins[@]}" -ne 1 ]; then
  echo "Expected 1 executable in $APP/Contents/MacOS/, found ${#bins[@]}" >&2
  exit 1
fi
BIN="${bins[0]}"

if pgrep -f "$BIN" >/dev/null 2>&1; then
  echo "Lampwick is already running ($BIN). Quit it before running perf.sh." >&2
  exit 1
fi

TMPDIR_PERF="$(mktemp -d)"
APP_PID=""

stop_app() {
  if [ -n "${APP_PID:-}" ]; then
    if kill -0 "$APP_PID" 2>/dev/null; then
      kill "$APP_PID" 2>/dev/null || true
      local i=0
      while [ "$i" -lt 25 ] && kill -0 "$APP_PID" 2>/dev/null; do
        sleep 0.2
        i=$((i + 1))
      done
      if kill -0 "$APP_PID" 2>/dev/null; then
        kill -9 "$APP_PID" 2>/dev/null || true
      fi
    fi
    wait "$APP_PID" 2>/dev/null || true
    APP_PID=""
  fi
}

cleanup() {
  stop_app
  rm -rf "$TMPDIR_PERF"
}
trap cleanup EXIT

wait_for_ready() {
  local log_file="$1"
  local i=0
  while [ "$i" -lt 75 ]; do
    if grep -q '\[perf\] library-ready' "$log_file" 2>/dev/null; then
      local line
      line="$(grep -m1 '\[perf\] library-ready' "$log_file")"
      echo "$line" | awk -F't=' '{print $2}' | awk -F'ms' '{print $1}'
      return 0
    fi
    if ! kill -0 "$APP_PID" 2>/dev/null; then
      echo "App exited before library-ready. Log:" >&2
      cat "$log_file" >&2 || true
      return 1
    fi
    sleep 0.2
    i=$((i + 1))
  done
  echo "Timed out waiting for [perf] library-ready (15 s). Log:" >&2
  cat "$log_file" >&2 || true
  return 1
}

ps_time_seconds() {
  local pid="$1"
  local raw
  raw="$(ps -o time= -p "$pid" 2>/dev/null | tr -d ' ' || true)"
  if [ -z "$raw" ]; then
    echo "0"
    return
  fi
  awk -v t="$raw" 'BEGIN {
    days = 0
    if (index(t, "-") > 0) {
      split(t, d, "-")
      days = d[1] + 0
      t = d[2]
    }
    n = split(t, p, ":")
    if (n == 3) {
      sec = days * 86400 + p[1] * 3600 + p[2] * 60 + p[3]
    } else if (n == 2) {
      sec = days * 86400 + p[1] * 60 + p[2]
    } else {
      sec = p[1] + 0
    }
    printf "%.3f\n", sec
  }'
}

ps_rss_kb() {
  local pid="$1"
  local raw
  raw="$(ps -o rss= -p "$pid" 2>/dev/null | tr -d ' ' || true)"
  if [ -z "$raw" ]; then
    echo "0"
  else
    echo "$raw"
  fi
}

ps_comm() {
  local pid="$1"
  local raw
  raw="$(ps -o comm= -p "$pid" 2>/dev/null || true)"
  if [ -z "$raw" ]; then
    echo "pid-$pid"
  else
    basename "$raw"
  fi
}

median_of() {
  printf '%s\n' "$@" | sort -n | awk '{a[NR]=$1} END {
    if (NR == 0) { print "0"; exit }
    if (NR % 2 == 1) { printf "%.1f\n", a[(NR+1)/2] }
    else { printf "%.1f\n", (a[NR/2] + a[NR/2+1]) / 2 }
  }'
}

# --- 1. Cold start (3 runs) ---
echo "==> Cold start (3 runs)"
cold_runs=()
for run in 1 2 3; do
  log_file="$TMPDIR_PERF/cold-$run.log"
  : > "$log_file"
  LAMPWICK_PERF=1 "$BIN" >/dev/null 2>"$log_file" &
  APP_PID=$!
  t_ms="$(wait_for_ready "$log_file")"
  cold_runs+=("$t_ms")
  echo "  Run $run: ${t_ms} ms"
  stop_app
  sleep 2
done
cold_median="$(median_of "${cold_runs[@]}")"
echo "  Median: ${cold_median} ms"

# --- 2. Idle CPU & RAM (+ optional interactive chapter open) ---
echo ""
echo "==> Idle measurement"
pgrep -f 'com.apple.WebKit' 2>/dev/null | sort -u > "$TMPDIR_PERF/wk_before.txt" || true

idle_log="$TMPDIR_PERF/idle.log"
: > "$idle_log"
LAMPWICK_PERF=1 "$BIN" >/dev/null 2>"$idle_log" &
APP_PID=$!
wait_for_ready "$idle_log" >/dev/null

if [ "$AUTO" -eq 1 ]; then
  echo "  Settling for 10 s..."
  sleep 10
else
  echo "Open a book, press -> five times and <- once, then leave the app alone and press Enter here"
  read -r _
  echo "  Settling for 10 s..."
  sleep 10
fi

pgrep -f 'com.apple.WebKit' 2>/dev/null | sort -u > "$TMPDIR_PERF/wk_after.txt" || true

pids=("$APP_PID")
while IFS= read -r wk_pid; do
  if [ -n "$wk_pid" ] && [ "$wk_pid" != "$APP_PID" ]; then
    pids+=("$wk_pid")
  fi
done < <(comm -13 "$TMPDIR_PERF/wk_before.txt" "$TMPDIR_PERF/wk_after.txt")

t0_list=()
names=()
for pid in "${pids[@]}"; do
  t0_list+=("$(ps_time_seconds "$pid")")
  names+=("$(ps_comm "$pid")")
done

echo "  Sampling ${#pids[@]} process(es) over 30 s..."
sleep 30

total_cpu_sec="0"
total_rss_kb=0
app_rss_kb=0

for idx in "${!pids[@]}"; do
  pid="${pids[$idx]}"
  name="${names[$idx]}"
  t0="${t0_list[$idx]}"
  t1="$(ps_time_seconds "$pid")"
  rss_kb="$(ps_rss_kb "$pid")"
  dt="$(awk -v a="$t0" -v b="$t1" 'BEGIN { d = b - a; if (d < 0) d = 0; printf "%.3f", d }')"
  cpu_pct="$(awk -v d="$dt" 'BEGIN { printf "%.2f", (d / 30.0) * 100.0 }')"
  rss_mb="$(awk -v k="$rss_kb" 'BEGIN { printf "%.1f", k / 1024.0 }')"
  echo "  PID $pid ($name): CPU ${cpu_pct}% (d=${dt}s), RSS ${rss_mb} MB"

  total_cpu_sec="$(awk -v s="$total_cpu_sec" -v d="$dt" 'BEGIN { printf "%.3f", s + d }')"
  total_rss_kb=$((total_rss_kb + rss_kb))
  if [ "$pid" = "$APP_PID" ]; then
    app_rss_kb="$rss_kb"
  fi
done

total_cpu_pct="$(awk -v d="$total_cpu_sec" 'BEGIN { printf "%.2f", (d / 30.0) * 100.0 }')"
total_rss_mb="$(awk -v k="$total_rss_kb" 'BEGIN { printf "%.1f", k / 1024.0 }')"
app_rss_mb="$(awk -v k="$app_rss_kb" 'BEGIN { printf "%.1f", k / 1024.0 }')"

chapter_count=0
chapter_median=""
chapter_max=""
if [ "$AUTO" -eq 0 ]; then
  chapter_vals=()
  while IFS= read -r val; do
    if [ -n "$val" ]; then
      chapter_vals+=("$val")
    fi
  done < <(grep '\[perf\] chapter ' "$idle_log" 2>/dev/null | awk -F'ms=' '{print $2}' | awk '{print $1}')

  chapter_count="${#chapter_vals[@]}"
  if [ "$chapter_count" -gt 0 ]; then
    chapter_median="$(median_of "${chapter_vals[@]}")"
    chapter_max="$(printf '%s\n' "${chapter_vals[@]}" | sort -n | tail -n 1)"
  fi
fi

stop_app

# --- 3. Report ---
run_date="$(date '+%Y-%m-%d %H:%M')"
macos_ver="$(sw_vers -productVersion)"
chip="$(sysctl -n machdep.cpu.brand_string)"

book_count=""
db_path="$HOME/Library/Application Support/com.abubakarwase.lampwick/library.sqlite"
if [ -f "$db_path" ] && command -v sqlite3 >/dev/null 2>&1; then
  bc_raw="$(sqlite3 "$db_path" 'SELECT COUNT(*) FROM books;' 2>/dev/null || true)"
  if [[ "$bc_raw" =~ ^[0-9]+$ ]]; then
    book_count="$bc_raw"
  fi
fi

cold_pass="$(awk -v v="$cold_median" 'BEGIN { print (v < 500.0) ? "Pass" : "Fail" }')"
cpu_pass="$(awk -v v="$total_cpu_pct" 'BEGIN { print (v < 1.0) ? "Pass" : "Fail" }')"
ram_pass="$(awk -v v="$total_rss_mb" 'BEGIN { print (v < 200.0) ? "Pass" : "Fail" }')"

echo ""
echo "### Performance Results"
echo ""
echo "- Date: $run_date"
echo "- macOS: $macos_ver"
echo "- Chip: $chip"
if [ -n "$book_count" ]; then
  echo "- Books in library: $book_count"
fi
if [ "$AUTO" -eq 1 ]; then
  echo "- Mode: \`--auto\` (library idle)"
else
  echo "- Mode: interactive (reader idle + chapter open)"
fi
echo ""
echo "| Metric | Budget | Result | Pass |"
echo "| --- | --- | --- | --- |"
echo "| Cold start (median of 3) | < 500 ms | ${cold_median} ms (${cold_runs[0]}, ${cold_runs[1]}, ${cold_runs[2]} ms) | ${cold_pass} |"
echo "| Idle CPU (30 s, total) | < 1% | ${total_cpu_pct}% | ${cpu_pass} |"
echo "| Idle RAM (total / app) | < 200 MB | ${total_rss_mb} MB (app: ${app_rss_mb} MB) | ${ram_pass} |"
if [ "$AUTO" -eq 0 ]; then
  if [ "$chapter_count" -gt 0 ]; then
    chap_pass="$(awk -v v="$chapter_median" 'BEGIN { print (v < 100.0) ? "Pass" : "Fail" }')"
    echo "| Chapter open (median / max) | < 100 ms | ${chapter_median} ms / ${chapter_max} ms (n=${chapter_count}) | ${chap_pass} |"
  else
    echo "| Chapter open | < 100 ms | no [perf] chapter marks recorded | Fail |"
  fi
fi
