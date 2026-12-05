@echo off
title SelfNote - Internet Erisimi (Canli Link)
echo ========================================================
echo       SelfNote Internet Uzerinden Baslatiliyor
echo ========================================================
echo.
cd /d "%~dp0"

echo 1) SelfNote yerel sunucusu arka planda baslatiliyor...
start "SelfNote Sunucu" cmd /k "npm start"

echo 2) 3 saniye bekleniyor...
timeout /t 3 /nobreak >nul

echo.
echo ========================================================
echo  DUNYANIN HER YERINDEN ERISIM ICIN INTERNET LINKI:
echo  (Asagida belirecek HTTPS adresine telefonunuzdan veya 
echo   baska bir bilgisayardan girebilirsiniz)
echo ========================================================
echo.

npx localtunnel --port 3000

pause
