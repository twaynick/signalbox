#!/usr/bin/env bash
# Builds the Roku app zip you upload to the TV (Development Application Installer).
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p ../dist
rm -f ../dist/signalbox-roku.zip
zip -qr ../dist/signalbox-roku.zip manifest source components images fonts
echo "Built dist/signalbox-roku.zip"
