#!/usr/bin/env bash
# A package that a double click installs: deb.sh <AppImage> <version> <out.deb>
# It only brings the AppImage. Its first start puts a copy in the home folder, which updates itself.
set -euo pipefail
root=$(mktemp -d)
chmod 755 "$root"
install -Dm755 "$1" "$root/opt/progress-graph/progress-graph.AppImage"
install -Dm644 "$(dirname "$0")/../assets/icon.png" "$root/usr/share/icons/hicolor/256x256/apps/progress-graph.png"
mkdir -p "$root/usr/share/applications" "$root/DEBIAN"
cat > "$root/usr/share/applications/progress-graph.desktop" <<'ENTRY'
[Desktop Entry]
Type=Application
Name=Progress Graph
Exec=/opt/progress-graph/progress-graph.AppImage %u
Icon=progress-graph
Terminal=false
Categories=Network;InstantMessaging;
MimeType=x-scheme-handler/progressgraph;
StartupWMClass=progress-graph
ENTRY
cat > "$root/DEBIAN/control" <<CONTROL
Package: progress-graph
Version: $2
Architecture: amd64
Maintainer: Progress Graph <noreply@github.com>
Installed-Size: $(du -sk "$root/opt" | cut -f1)
Depends: fuse3, libpulse0, libxss1, libglib2.0-0 | libglib2.0-0t64, libc6 (>= 2.35), libasound2 | libasound2t64, libfontconfig1, libfreetype6, libvulkan1, libwayland-client0, libx11-6, libx11-xcb1, libxcb1, libdbus-1-3
Recommends: mesa-vulkan-drivers, gnome-keyring | kwalletmanager
Section: net
Priority: optional
Homepage: https://progress-graph.vercel.app
Description: Goals, chats and friends from Progress Graph
CONTROL
dpkg-deb --root-owner-group -Zxz --build "$root" "$3"
rm -rf "$root"
