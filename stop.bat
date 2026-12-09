@echo off
setlocal
title SelfNote Durduruluyor...
cd /d "%~dp0"

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$pidFile = 'data\selfnote.pid';" ^
  "$stopped = $false;" ^
  "if (Test-Path $pidFile) {" ^
  "  $savedPid = ((Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1) + '').Trim();" ^
  "  if ($savedPid -match '^\d+$') {" ^
  "    $proc = Get-Process -Id ([int]$savedPid) -ErrorAction SilentlyContinue;" ^
  "    if ($proc -and $proc.ProcessName -eq 'node') {" ^
  "      Stop-Process -Id ([int]$savedPid) -Force;" ^
  "      Write-Host ('SelfNote durduruldu. (PID: ' + $savedPid + ')') -ForegroundColor Green;" ^
  "      $stopped = $true" ^
  "    }" ^
  "  }" ^
  "  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue" ^
  "}" ^
  "if (-not $stopped) {" ^
  "  try {" ^
  "    $procs = Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'src[/\\]server\.js' };" ^
  "    foreach ($pr in $procs) {" ^
  "      Stop-Process -Id $pr.ProcessId -Force -ErrorAction SilentlyContinue;" ^
  "      Write-Host ('SelfNote durduruldu. (PID: ' + $pr.ProcessId + ')') -ForegroundColor Green;" ^
  "      $stopped = $true" ^
  "    }" ^
  "  } catch {}" ^
  "}" ^
  "if (-not $stopped) {" ^
  "  Write-Host 'Calisan SelfNote sunucusu bulunamadi.' -ForegroundColor Yellow" ^
  "}"

ping 127.0.0.1 -n 3 >nul
endlocal
