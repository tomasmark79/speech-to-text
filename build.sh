#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$(realpath "$0")")"
uuid='speech-to-text@digitalspace.name'
install_extension=false
while getopts ':bri' option; do
    case "$option" in
        b|r) ;;
        i) install_extension=true ;;
        *) echo 'Použití: ./build.sh [-b|-r] [-i]' >&2; exit 1 ;;
    esac
done
glib-compile-schemas --strict schemas
mkdir -p dist
gnome-extensions pack --force --out-dir=dist \
    --extra-source=app --extra-source=subtitles.js --extra-source=LICENSE .
echo "Balíček: $PWD/dist/$uuid.shell-extension.zip"
if "$install_extension"; then
    gnome-extensions install --force "dist/$uuid.shell-extension.zip"
    echo "Po odhlášení a přihlášení aktivujte: gnome-extensions enable $uuid"
fi
