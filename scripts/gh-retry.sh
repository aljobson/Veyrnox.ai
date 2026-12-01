# Source this to make `gh` retry when GitHub answers with a 5xx, up to 4 tries.
# One unlucky read among the dozens in the retention step used to stop the whole
# production deploy (deploy-failures #2838 and #2861). Only for steps that read:
# a retried write could happen twice. Any other failure is returned at once, and
# output from a failed try is never passed on.
gh() {
  local attempt out err status
  out=$(mktemp)
  err=$(mktemp)
  for attempt in 1 2 3 4; do
    status=0
    command gh "$@" >"$out" 2>"$err" || status=$?
    if [ "$status" -eq 0 ]; then
      cat "$out"
      break
    fi
    cat "$err" >&2
    if [ "$attempt" -eq 4 ] || ! grep -qE 'HTTP 5[0-9]{2}' "$err"; then
      break
    fi
    sleep "$((attempt * ${GH_RETRY_SECONDS:-5}))"
  done
  rm -f "$out" "$err"
  return "$status"
}
