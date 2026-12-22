#!/usr/bin/env bash
# Builds the LG (webOS) and Samsung (Tizen) apps into dist/:
#   dist/signalbox-lg-vX.Y.Z.ipk        install with LG's Developer Mode app or the Homebrew Channel
#   dist/signalbox-samsung-vX.Y.Z/      the Samsung app's files; Tizen Studio signs and installs them
#   dist/signalbox-samsung-vX.Y.Z.wgt   only when the Tizen CLI and a signing profile are set up (SB_TIZEN_PROFILE)
set -euo pipefail
cd "$(dirname "$0")/.."
ver="$(node -p "require('./package.json').version")"
out="dist/tvapps"
rm -rf "$out" && mkdir -p "$out/lg" "$out/samsung"

cp tvapps/shell/index.html tvapps/shell/start.js tvapps/shell/start.css tvapps/shell/share-tech-mono.woff2 "$out/lg/"
cp tvapps/lg/*.png "$out/lg/"
node -e "const fs=require('fs'),j=JSON.parse(fs.readFileSync('tvapps/lg/appinfo.json'));j.version=process.argv[1];fs.writeFileSync(process.argv[2],JSON.stringify(j,null,2)+'\n')" "$ver" "$out/lg/appinfo.json"

cp tvapps/shell/index.html tvapps/shell/start.js tvapps/shell/start.css tvapps/shell/share-tech-mono.woff2 tvapps/samsung/icon.png "$out/samsung/"
sed "s/version=\"[0-9.]*\" viewmodes/version=\"$ver\" viewmodes/" tvapps/samsung/config.xml > "$out/samsung/config.xml"

# LG: ares-package from LG's webOS CLI (npm @webos-tools/cli)
npx --yes -p @webos-tools/cli@3 ares-package --no-minify "$out/lg" -o "$out" >/dev/null
mv "$out"/site.signalbox.tv_*_all.ipk "dist/signalbox-lg-v$ver.ipk"

# Samsung: apps must be signed with a Samsung certificate made in Tizen Studio's Certificate Manager
rm -rf "dist/signalbox-samsung-v$ver" && cp -r "$out/samsung" "dist/signalbox-samsung-v$ver"
if command -v tizen >/dev/null && [ -n "${SB_TIZEN_PROFILE:-}" ]; then
  tizen package -t wgt -s "$SB_TIZEN_PROFILE" -- "$out/samsung" >/dev/null
  mv "$out"/samsung/*.wgt "dist/signalbox-samsung-v$ver.wgt"
fi
rm -rf "$out"
ls dist | grep -E "signalbox-(lg|samsung)" | sed 's#^#Built dist/#'
