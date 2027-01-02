#!/usr/bin/env bash
set -euo pipefail
cd "$RUNNER_TEMP/e2e"
mkdir -p "$OUT"
# A throwaway TLS endpoint on loopback, trusted only in this disposable AVD.
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -keyout local.key -out local.crt -subj /CN=localhost -addext 'subjectAltName=DNS:localhost' 2>/dev/null
adb root
adb wait-for-device
adb remount
adb reboot
adb wait-for-device
# Just after a restart the phone can still hang up on this.
for try in 1 2 3 4 5 6; do
  timeout 30 adb root || true
  sleep 2
  timeout 60 adb wait-for-device || true
  if [ "$(timeout 15 adb shell id -u 2>/dev/null | tr -d '\r')" = 0 ]; then break; fi
  echo "adb is not root yet, try $try"
done
adb remount
timeout 180 adb shell 'until [ "$(getprop sys.boot_completed)" = 1 ]; do sleep 1; done'
adb shell input keyevent 82
adb push local.crt /system/etc/security/cacerts/$(openssl x509 -in local.crt -subject_hash_old -noout).0
adb shell restorecon -R /system/etc/security/cacerts
adb reverse tcp:9443 tcp:9443
node --experimental-strip-types "${SCRIPT:-tasks}.mjs"
