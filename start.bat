@echo off
setlocal
title SelfNote Baslatiliyor...
cd /d "%~dp0"

if not exist data mkdir data

if not exist node_modules (
    echo Bagimliliklar yukleniyor...
    call npm install
    if errorlevel 1 (
        echo [HATA] npm install basarisiz oldu.
        pause
        exit /b 1
    )
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$pidFile = 'data\selfnote.pid';" ^
  "$port = 3000;" ^
  "if (Test-Path '.env') { $m = Select-String -Path '.env' -Pattern '^\s*PORT\s*=\s*(\d+)' | Select-Object -First 1; if ($m) { $port = [int]$m.Matches[0].Groups[1].Value } }" ^
  "if (Test-Path $pidFile) {" ^
  "  $oldPid = ((Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1) + '').Trim();" ^
  "  if ($oldPid -match '^\d+$') {" ^
  "    $proc = Get-Process -Id ([int]$oldPid) -ErrorAction SilentlyContinue;" ^
  "    if ($proc -and $proc.ProcessName -eq 'node') {" ^
  "      Write-Host ('SelfNote zaten arka planda calisiyor! -> http://localhost:' + $port + ' (PID: ' + $oldPid + ')') -ForegroundColor Yellow;" ^
  "      exit 0" ^
  "    }" ^
  "  }" ^
  "  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue" ^
  "}" ^
  "try {" ^
  "  $p = Start-Process -FilePath 'node' -ArgumentList '--experimental-sqlite','src/server.js' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -RedirectStandardOutput 'data\selfnote.log' -RedirectStandardError 'data\selfnote.err.log' -PassThru;" ^
  "  $p.Id | Set-Content -Path $pidFile -Encoding ASCII;" ^
  "  Start-Sleep -Milliseconds 1200;" ^
  "  if ($p.HasExited) {" ^
  "    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue;" ^
  "    Write-Host '[HATA] SelfNote baslatilamadi! Son hata kaydi:' -ForegroundColor Red;" ^
  "    if (Test-Path 'data\selfnote.err.log') { Get-Content 'data\selfnote.err.log' -Tail 15 }" ^
  "    exit 1" ^
  "  }" ^
  "  Write-Host ('SelfNote arka planda baslatildi! -> http://localhost:' + $port + ' (PID: ' + $p.Id + ')') -ForegroundColor Green;" ^
  "  Write-Host 'Siyah pencere kapanacak, sunucu arka planda calismaya devam edecek.'" ^
  "} catch {" ^
  "  Write-Host ('[HATA] Baslatma hatasi: ' + $_.Exception.Message) -ForegroundColor Red;" ^
  "  exit 1" ^
  "}"

if errorlevel 1 (
    pause
    exit /b 1
)

ping 127.0.0.1 -n 3 >nul
endlocal
