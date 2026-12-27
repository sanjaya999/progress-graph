#!/usr/bin/env bash
# Only used in a fresh runner session without a display or a real credential store.
set -euo pipefail
export HOME="$(mktemp -d)" XDG_RUNTIME_DIR="$(mktemp -d)"
unset DISPLAY WAYLAND_DISPLAY XDG_DATA_HOME XDG_CONFIG_HOME
probe() {
  PG_STORE_PROBE="$1" timeout 25 cargo test --locked --offline --quiet --bin progress-graph isolated_secret_service -- --ignored
}
export RUSTUP_HOME="${RUSTUP_HOME:?}" CARGO_HOME="${CARGO_HOME:?}"
DBUS_SESSION_BUS_ADDRESS="unix:path=$HOME/absent" probe missing
printf '%s' fixture | gnome-keyring-daemon --unlock --components=secrets >/dev/null
probe writable
gdbus call --session --dest org.freedesktop.secrets --object-path /org/freedesktop/secrets \
  --method org.freedesktop.Secret.Service.Lock "['/org/freedesktop/secrets/collection/login']" >/dev/null
gdbus call --session --dest org.freedesktop.secrets --object-path /org/freedesktop/secrets/collection/login \
  --method org.freedesktop.DBus.Properties.Get org.freedesktop.Secret.Collection Locked | grep true
probe locked
