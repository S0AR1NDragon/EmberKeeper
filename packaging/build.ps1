# Сборка установщиков EmberKeeper.
#
#   pwsh -File packaging/build.ps1                 # всё, что возможно на этой ОС
#   pwsh -File packaging/build.ps1 -Targets windows
#   pwsh -File packaging/build.ps1 -Version 1.2.0
#
# Что получается в dist/:
#   EmberKeeper-<v>-Setup-x64.exe   — установщик Windows (лаунчер + WebView2,
#                                    откат на браузер, ярлыки, деинсталлятор)
#   EmberKeeper-<v>-portable.zip    — портативная версия (без установки)
#   EmberKeeper-<v>-Setup-*.exe     — NSIS-установщик Electron (если собирался)
#   EmberKeeper-<v>-*.AppImage      — Linux (если собирался)
#
# Требуется: dotnet 8 SDK для Windows-цели, Node.js 18+ для Electron.

param(
    [string]$Version = "1.0.0",
    [ValidateSet("all", "windows", "electron", "app")]
    [string[]]$Targets = @("all"),
    [switch]$SkipChecks
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$dist = Join-Path $root "dist"
$payloadStage = Join-Path $root "dist/payload-stage"

$script:buildLog = @()
function Log($msg) {
    $line = "$(Get-Date -Format HH:mm:ss)  $msg"
    $script:buildLog += $line
    Write-Host $line
}
function FlushLog {
    $path = Join-Path $root "dist/build.log"
    New-Item -ItemType Directory -Force -Path (Split-Path $path) | Out-Null
    $script:buildLog | Set-Content -Path $path -Encoding utf8
}
function Say($msg) { Write-Host "== $msg" -ForegroundColor Cyan; Log "ШАГ $msg" }
function Ok($msg) { Write-Host "   ✓ $msg" -ForegroundColor Green }
function Warn($msg) { Write-Host "   ! $msg" -ForegroundColor Yellow }

Push-Location $root
try {
    Log ("ОС: " + [System.Environment]::OSVersion.VersionString + " · root=" + $root)
    if ($Targets -contains "all") { $Targets = @("windows", "electron", "app") }

    $npm = Get-Command npm -ErrorAction SilentlyContinue
    if (-not $SkipChecks -and $npm) {
        Say "Проверки приложения"
        & node scripts/audit.mjs
        if ($LASTEXITCODE -ne 0) { throw "аудит не прошёл" }
        & node scripts/scopecheck.mjs
        if ($LASTEXITCODE -ne 0) { throw "scopecheck не прошёл" }
        & node tests/core.test.mjs
        if ($LASTEXITCODE -ne 0) { throw "тесты ядра не прошли" }
        Ok "проверки пройдены"
    }

    New-Item -ItemType Directory -Force -Path $dist | Out-Null

    # ---------- 1. Портативная сборка приложения ----------
    Say "Портативная версия"
    if (Test-Path $payloadStage) { Remove-Item $payloadStage -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $payloadStage | Out-Null

    $include = @("index.html", "player.html", "app.html", "manifest.json", "manifest-player.json", "sw.js", "server.mjs", "server-room.mjs", "assistant-gateway.mjs", "image-ai-gateway.mjs", "image-model-setup.mjs", "map-model-installer.mjs", "map-model-conversion.mjs", "map-diffusion-runtime.mjs", "package.json",
                 "css", "js", "assets", "data", "README.md", "LICENSE")
    foreach ($item in $include) {
        $src = Join-Path $root $item
        if (Test-Path $src) { Copy-Item $src (Join-Path $payloadStage $item) -Recurse -Force }
    }

    # служебные файлы для запуска без установки
    $readme = Join-Path $root "packaging/portable-README.txt"
    if (Test-Path $readme) { Copy-Item $readme (Join-Path $payloadStage "КАК ЗАПУСТИТЬ.txt") -Force }

    $portable = Join-Path $dist "EmberKeeper-$Version-portable.zip"
    if (Test-Path $portable) { Remove-Item $portable -Force }
    Compress-Archive -Path (Join-Path $payloadStage "*") -DestinationPath $portable -CompressionLevel Optimal
    Ok ("portable.zip: {0:N1} МБ" -f ((Get-Item $portable).Length / 1MB))

    # ---------- 2. Windows-установщик ----------
    if ($Targets -contains "windows") {
        Say "Установщик Windows (лаунчер + WebView2)"
        $dotnet = (Get-Command dotnet -ErrorAction SilentlyContinue)
        if (-not $dotnet) { throw "нужен .NET 8 SDK: https://dotnet.microsoft.com/download" }

        $launcherDir = Join-Path $root "packaging/launcher"
        $setupDir = Join-Path $root "packaging/windows"
        $winStage = Join-Path $payloadStage/../win-stage"
        if (Test-Path $winStage) { Remove-Item $winStage -Recurse -Force }

        & dotnet publish (Join-Path $launcherDir "EmberKeeperLauncher.csproj") -c Release -r win-x64 `
            --self-contained true -p:Version=$Version -p:DebugType=none -o $winStage
        if ($LASTEXITCODE -ne 0) { throw "сборка лаунчера не удалась" }

        # приложение внутрь папки лаунчера
        foreach ($item in @("index.html", "player.html", "app.html", "manifest.json", "manifest-player.json", "sw.js", "server.mjs", "server-room.mjs", "assistant-gateway.mjs", "image-ai-gateway.mjs", "image-model-setup.mjs", "map-model-installer.mjs", "map-model-conversion.mjs", "map-diffusion-runtime.mjs", "package.json", "css", "js", "assets", "data")) {
            Copy-Item (Join-Path $root $item) (Join-Path $winStage $item) -Recurse -Force
        }
        Copy-Item (Join-Path $root "assets/img/logo.ico") (Join-Path $winStage "app.ico") -Force

        # payload.zip = всё содержимое win-stage
        $payload = Join-Path $setupDir "payload.zip"
        if (Test-Path $payload) { Remove-Item $payload -Force }
        Compress-Archive -Path (Join-Path $winStage "*") -DestinationPath $payload -CompressionLevel Optimal
        Ok ("payload.zip: {0:N1} МБ" -f ((Get-Item $payload).Length / 1MB))

        $setupOut = Join-Path $dist "setup"
        if (Test-Path $setupOut) { Remove-Item $setupOut -Recurse -Force }
        & dotnet publish (Join-Path $setupDir "EmberKeeperSetup.csproj") -c Release -r win-x64 `
            --self-contained true -p:Version=$Version -p:DebugType=none -o $setupOut
        if ($LASTEXITCODE -ne 0) { throw "сборка установщика не удалась" }

        $setupExe = Join-Path $setupOut "EmberKeeperSetup.exe"
        if (-not (Test-Path $setupExe)) { throw "установщик не появился" }
        $final = Join-Path $dist "EmberKeeper-$Version-Setup-x64.exe"
        Move-Item $setupExe $final -Force
        Ok ("Setup-x64.exe: {0:N1} МБ" -f ((Get-Item $final).Length / 1MB))

        # деинсталлятор кладём рядом с приложением тоже (его ищет реестр)
        Remove-Item $payload -Force
    }

    # ---------- 3. Electron (NSIS для win, AppImage для linux) ----------
    if ($Targets -contains "electron") {
        Say "Electron-сборка"
        if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Warn "нет npm — пропускаю Electron"; }
        else {
            Push-Location (Join-Path $root "packaging/electron")
            try {
                if (-not (Test-Path "node_modules")) { & npm install --no-audit --no-fund }
                if ($IsWindows -or $env:OS -eq "Windows_NT") {
                    & npm run dist:win
                } else {
                    & npm run dist:linux
                }
                if ($LASTEXITCODE -ne 0) { Warn "electron-builder вернул ошибку (это не блокирует основной установщик)" }
                else { Ok "electron-артефакты в dist/electron" }
            }
            finally { Pop-Location }
        }
    }

    # ---------- итог ----------
    Say "Готово"
    Get-ChildItem $dist -File | Sort-Object Name | ForEach-Object {
        "  {0,-44} {1,8:N1} МБ" -f $_.Name, ($_.Length / 1MB)
    }
}
catch {
    $err = $_.Exception.Message
    $line = $_.InvocationInfo.ScriptLineNumber
    Log ("ОШИБКА на строке " + $line + ": " + $err)
    FlushLog
    throw ("Сборка EmberKeeper остановлена: " + $err)
}
finally {
    FlushLog
    Pop-Location
}
