#!/usr/bin/env bash
# ============================================================
# EmberKeeper · оболочка Capacitor для Android
# Собирает www/ из корня приложения и готовит shell/ — проект,
# в котором CI запускает `npx cap add android && gradlew assembleDebug`.
# ============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SHELL_DIR="$ROOT/packaging/android/shell"
WWW="$SHELL_DIR/www"

echo "== корень приложения: $ROOT"
rm -rf "$WWW"
mkdir -p "$WWW"

# копируем только то, что нужно в APK: без тестов, скриптов и сервера
for item in index.html player.html app.html manifest.json manifest-player.json sw.js css js assets data; do
  if [ -e "$ROOT/$item" ]; then
    cp -R "$ROOT/$item" "$WWW/"
  else
    echo "! нет $item" >&2
  fi
done

# 20 МБ библиотеки в APK — нормально, но проверим, что она на месте
if [ ! -f "$WWW/data/library.json" ]; then
  echo "✗ data/library.json отсутствует — приложение соберётся без библиотеки" >&2
fi

cat > "$SHELL_DIR/package.json" <<'JSON'
{
  "name": "emberkeeper-android",
  "version": "1.0.0",
  "private": true,
  "description": "EmberKeeper для Android (Capacitor)",
  "scripts": {
    "sync": "cap sync android",
    "build": "cd android && ./gradlew assembleDebug"
  },
  "dependencies": {
    "@capacitor/android": "7.6.11",
    "@capacitor/app": "7.1.2",
    "@capacitor/core": "7.6.11",
    "@capacitor/device": "7.0.4",
    "@capacitor/status-bar": "7.0.6"
  },
  "devDependencies": {
    "@capacitor/cli": "7.6.11"
  }
}
JSON

cat > "$SHELL_DIR/capacitor.config.json" <<'JSON'
{
  "appId": "app.emberkeeper.dm",
  "appName": "EmberKeeper",
  "webDir": "www",
  "bundledWebRuntime": false,
  "android": {
    "allowMixedContent": true,
    "captureInput": true,
    "webContentsDebuggingEnabled": false
  },
  "server": {
    "androidScheme": "https"
  },
  "plugins": {
    "StatusBar": {
      "style": "DARK",
      "backgroundColor": "#0b0806"
    }
  }
}
JSON

# иконки и заставка из существующих ассетов
if [ -x "$(command -v convert)" ] || command -v convert >/dev/null 2>&1; then
  mkdir -p "$SHELL_DIR/resources"
  convert "$ROOT/assets/img/logo-512.png" -resize 1024x1024 "$SHELL_DIR/resources/icon.png"
  convert "$ROOT/assets/img/logo-512.png" -resize 2732x2732 \
    -background '#0b0806' -gravity center -extent 2732x2732 "$SHELL_DIR/resources/splash.png"
fi

echo "== оболочка готова: $SHELL_DIR"
du -sh "$WWW" 2>/dev/null || true
ls -1 "$WWW"
