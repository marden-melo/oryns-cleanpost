#!/bin/bash
# Builds "Oryns CleanPost.app" for Apple silicon and Intel, and a zip of it, in apps/mac/build.
# Needs macOS with the Xcode command line tools, and the site already built (pnpm run build).
set -euo pipefail
cd "$(dirname "$0")"

VERSION=$(node -p "require('../../packages/cleanpost/package.json').version")
SITE=../site/dist
APP="build/Oryns CleanPost.app"
[ -f "$SITE/index.html" ] || { echo "Build the site first: pnpm run build" >&2; exit 1; }

rm -rf build
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" build/AppIcon.iconset
sed "s/VERSION/$VERSION/" Info.plist > "$APP/Contents/Info.plist"
cp -R "$SITE" "$APP/Contents/Resources/site"

for ARCH in arm64 x86_64; do
  xcrun swiftc -O -swift-version 5 -target "$ARCH-apple-macos13.3" main.swift -o "build/$ARCH" &
done
xcrun swiftc -swift-version 5 icon.swift -o build/icon &
for JOB in $(jobs -p); do wait "$JOB"; done
lipo -create build/arm64 build/x86_64 -output "$APP/Contents/MacOS/CleanPost"

for SIZE in 16 32 128 256 512; do
  build/icon icon.svg "build/AppIcon.iconset/icon_${SIZE}x${SIZE}.png" "$SIZE" 0.09
  build/icon icon.svg "build/AppIcon.iconset/icon_${SIZE}x${SIZE}@2x.png" "$((SIZE * 2))" 0.09
done
iconutil -c icns build/AppIcon.iconset -o "$APP/Contents/Resources/AppIcon.icns"
build/icon menu.svg "$APP/Contents/Resources/menu.png" 72

# Ad hoc by default. Set SIGN_IDENTITY to a Developer ID to sign for distribution.
codesign --force --options runtime --sign "${SIGN_IDENTITY:--}" "$APP"
codesign --verify --strict "$APP"
ditto -c -k --keepParent "$APP" "build/Oryns-CleanPost-mac.zip"
rm -rf build/arm64 build/x86_64 build/icon build/AppIcon.iconset
echo "build/Oryns-CleanPost-mac.zip"
