#!/usr/bin/env bash
# Inside the emulator step: trust the run's certificate, point the app and the two stand-in hosts at
# this machine, fill the database, then take one group of pictures.
# Needs: SITE (the website checkout, its stack already started with MODE=app), PART, APK, OUT, DRIVERS.
set -euo pipefail
adb root && adb wait-for-device && adb remount && adb reboot && adb wait-for-device
adb root && adb wait-for-device && adb remount
timeout 180 adb shell 'until [ "$(getprop sys.boot_completed)" = 1 ]; do sleep 1; done'
adb shell input keyevent 82
cert="$SITE/logs/local.crt"
adb push "$cert" "/system/etc/security/cacerts/$(openssl x509 -in "$cert" -subject_hash_old -noout).0"
adb shell restorecon -R /system/etc/security/cacerts
adb shell 'echo "127.0.0.1 tiles.openfreemap.org media.giphy.com" >> /system/etc/hosts'
for port in 9443 9444 9445; do adb reverse "tcp:$port" "tcp:$port"; done
adb reverse tcp:443 tcp:9446
cd "$DRIVERS"
node app/scripts/ui-shots/app.mjs
