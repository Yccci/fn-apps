#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)"
pid=""
cleanup(){
 local rc=$?
 if ((rc != 0)); then
  echo "=== supervisor log ===" >&2; cat "$tmp/supervisor.log" >&2 || true
  echo "=== runtime state ===" >&2; ls -la "$tmp/runtime" >&2 || true
  for file in "$tmp/runtime/"*.json; do if [[ -f "$file" ]]; then echo "$file" >&2; cat "$file" >&2; fi; done
 fi
 if [[ -n "$pid" ]]; then kill -TERM "$pid" 2>/dev/null || true; wait "$pid" || true; fi
 rm -rf "$tmp"
}
trap cleanup EXIT
go build -o "$tmp/base" .
go build -ldflags="-X main.runtimeVersionOverride=99.0.0" -o "$tmp/candidate" .
base_version="$("$tmp/base" -version)"
test "$("$tmp/candidate" -version)" = 99.0.0
sock="$tmp/app.sock"
mkdir -p "$tmp/data"
printf '[]\n' > "$tmp/data/1000.json"
start(){
 "$tmp/base" -supervise -runtime-dir "$tmp/runtime" -socket "$sock" -data "$tmp/data" >"$tmp/supervisor.log" 2>&1 &
 pid=$!
}
wait_for(){
 python3 - "$sock" "$tmp/runtime/result.json" "$1" "$2" "$3" <<'PY'
import json, os, socket, sys, time, http.client
sock, status, version, state, target=sys.argv[1:]
class UnixHTTP(http.client.HTTPConnection):
    def connect(self):
        self.sock=socket.socket(socket.AF_UNIX)
        self.sock.settimeout(1)
        self.sock.connect(sock)
end=time.monotonic()+45
while time.monotonic()<end:
    c=UnixHTTP('localhost',timeout=1)
    try:
        c.request('GET','/app/webdock/api/runtime-health',headers={'X-Trim-Userid':'1000'})
        r=c.getresponse()
        health=json.loads(r.read())
        if r.status==200 and health.get('version')==version and health.get('abi')==1:
            if state=='-': sys.exit(0)
            with open(status) as f: result=json.load(f)
            if result.get('state')==state and result.get('target')==target: sys.exit(0)
    except (OSError,ValueError,http.client.HTTPException):
        pass
    finally:
        c.close()
    time.sleep(.25)
raise SystemExit('timed out: '+version+' '+state+' '+target)
PY
}
stage(){
 python3 - "$tmp/runtime" "$1" "$2" <<'PY'
import hashlib,json,os,shutil,sys
root,source,version=sys.argv[1:]
with open(source,'rb') as f: data=f.read()
digest=hashlib.sha256(data).hexdigest()
name=os.path.join(root,'webdock-'+version+'-'+digest)
shutil.copyfile(source,name)
os.chmod(name,0o700)
temp=os.path.join(root,'.test-pending')
with open(temp,'w') as f: json.dump({'version':version,'sha256':digest,'size':len(data)},f)
os.replace(temp,os.path.join(root,'pending.json'))
PY
}
start
wait_for "$base_version" - -
echo "base runtime healthy"
stage "$tmp/candidate" 99.0.0
wait_for 99.0.0 success 99.0.0
echo "candidate runtime healthy and committed"
# The candidate is a real ELF executable that exits immediately: rollback must work.
stage /bin/false 99.0.1
wait_for 99.0.0 failed 99.0.1
test "$(cat "$tmp/data/1000.json")" = '[]'
kill -TERM "$pid"; wait "$pid"; pid=""
start
wait_for 99.0.0 - -
echo "runtime upgrade, rollback, persistent selection and data preservation passed"
