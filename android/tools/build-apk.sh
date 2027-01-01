#!/bin/sh
# 利用者へ渡す APK を組み、署名が固定鍵のものか確かめる。使い方: sh tools/build-apk.sh <置く先のフォルダ>
# 鍵の場所は JONGEN_KEYSTORE か local.properties の jongen.keystore（docs/DESIGN.md の 10）。
set -eu
cd "$(dirname "$0")/.."
OUT=${1:?置く先のフォルダを渡してください}
[ -z "$(git status --porcelain -- . ../index.html)" ] || { echo "コミットしていない変更があります" >&2; exit 1; }
node tools/rules-test.js 8
./gradlew --no-daemon ${GRADLE_ARGS:-} :core:test :app:assembleRelease
SDK=$(sed -n 's/^sdk\.dir=//p' local.properties 2>/dev/null || true)
SDK=${SDK:-$ANDROID_HOME}
SIGNER=$(find "$SDK/build-tools" -name apksigner | sort -V | tail -1)
APK=app/build/outputs/apk/release/app-release.apk
CERT=$("$SIGNER" verify --print-certs "$APK" | sed -n 's/^.*certificate SHA-256 digest: //p' | tr -d '\r' | sort -u)
[ "$CERT" = 139032f7daba05201efcb16516d3a60e70e6c4fc383eee7227bf8882912ca901 ] || { echo "固定鍵ではありません: $CERT" >&2; exit 1; }
NAME=$(sed -n 's/.*versionName = "\(.*\)".*/\1/p' app/build.gradle.kts)
mkdir -p "$OUT"
cp "$APK" "$OUT/jong-en-$NAME-$(git rev-parse --short HEAD).apk"
echo "$OUT/jong-en-$NAME-$(git rev-parse --short HEAD).apk"
