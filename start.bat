@echo off
title SelfNote - Not & Gorev Uygulamasi
echo ========================================================
echo          SelfNote Baslatiliyor...
echo ========================================================
echo.

cd /d "%~dp0"

echo Bagimliliklar kontrol ediliyor...
if not exist node_modules (
    echo Paketler yukleniyor...
    call npm install
)

echo Tarayici aciliyor...
start http://localhost:3000

echo.
echo SelfNote Calisiyor!
echo Durdurmak icin bu pencereyi kapatabilir veya Ctrl+C yapabilirsiniz.
echo ========================================================
echo.

call npm start
pause
