#!/usr/bin/env python3
"""
Проверка содержимого APK для EmberKeeper.

  python3 packaging/android/check-apk.py path/to/app-debug.apk

APK — это zip. Скрипт убеждается, что внутри действительно лежит
веб-приложение целиком: разметка, модули, стили, библиотека и иконки.
Без этого можно отдать пользователю «пустой» APK, который открывает
белый экран, и не заметить.
"""
import sys
import zipfile
from pathlib import Path

# Capacitor кладёт содержимое webDir (www) в assets/public
REQUIRED = {
    "разметка": "assets/public/index.html",
    "модули js": "assets/public/js/main.js",
    "активация": "assets/public/js/core/license.js",
    "проверка отзыва": "assets/public/js/core/revocation.js",
    "ключ проверки": "assets/public/js/core/license-config.js",
    "криптография": "assets/public/js/vendor/license-crypto.js",
    "стили": "assets/public/css/app.css",
    "библиотека": "assets/public/data/library.json",
    "иконки": "assets/public/assets/img/logo-512.png",
    "шрифты": "assets/public/assets/fonts/Nunito-Regular.ttf",
    "manifest": "assets/public/manifest.json",
}

MIN_LIBRARY = 5_000_000      # библиотека весит ~20 МБ; меньше — явно обрезана

# приложение игрока: телефон — это не зеркало экрана мастера
PLAYER = {
    "вход игрока": "assets/public/app.html",
    "логика игрока": "assets/public/js/player-app.js",
    "стили игрока": "assets/public/css/player-app.css",
    "манифест игрока": "assets/public/manifest-player.json",
}


def main(argv: list[str]) -> int:
    args = [a for a in argv[1:] if not a.startswith('--')]
    with_player = '--player' in argv
    if len(args) != 1:
        print("использование: check-apk.py путь/к/файлу.apk [--player]", file=sys.stderr)
        return 2

    apk = Path(args[0])
    if not apk.exists():
        print(f"✗ нет файла: {apk}", file=sys.stderr)
        return 1

    size_mb = apk.stat().st_size / 1024 / 1024
    print(f"APK: {apk.name} · {size_mb:.1f} МБ")

    ok = True
    with zipfile.ZipFile(apk) as z:
        names = z.namelist()
        for label, path in REQUIRED.items():
            hit = next((n for n in names if n.endswith(path)), None)
            if hit:
                print(f"  ✓ {label}: {hit}")
            else:
                print(f"  ✗ {label}: нет {path}")
                ok = False

        if with_player:
            for label, path in PLAYER.items():
                if any(n.endswith(path) for n in names):
                    print(f"  ✓ {label}: {path.rsplit('/', 1)[-1]}")
                else:
                    print(f"  ✗ {label}: нет {path}")
                    ok = False

        plugins = next((n for n in names if n.endswith("assets/capacitor.plugins.json")), None)
        if not plugins or b'com.capacitorjs.plugins.device.DevicePlugin' not in z.read(plugins):
            print("  ✗ Android Device plugin не включён в APK")
            ok = False
        else:
            print("  ✓ Android Device plugin включён")
        config = next((n for n in names if n.endswith("assets/public/js/core/license-config.js")), None)
        if not config or b'LICENSE_ENABLED = true' not in z.read(config):
            print("  ✗ активация не включена")
            ok = False
        if any(n.lower().endswith(('.pem', '.key')) for n in names):
            print("  ✗ в APK обнаружен файл ключа")
            ok = False

        lib = next((n for n in names if n.endswith("data/library.json")), None)
        if lib:
            lib_size = z.getinfo(lib).file_size
            print(f"  · библиотека: {lib_size:,} байт")
            if lib_size < MIN_LIBRARY:
                print(f"  ✗ библиотека обрезана (ожидалось ≥ {MIN_LIBRARY:,})")
                ok = False

        # само приложение Android должно быть на месте
        if not any(n == "AndroidManifest.xml" for n in names):
            print("  ✗ нет AndroidManifest.xml — это не APK")
            ok = False

        print(f"  · всего файлов: {len(names)}")

    if size_mb < 8:
        print("  ✗ APK подозрительно мал для приложения с библиотекой")
        ok = False

    print("✓ APK полный" if ok else "✗ APK неполный")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
