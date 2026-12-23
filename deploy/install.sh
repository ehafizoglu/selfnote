#!/usr/bin/env bash
# SelfNote - Linux VPS one-shot installer (Ubuntu 22.04/24.04, Debian 12)
# Usage: sudo bash deploy/install.sh  (or plain: bash deploy/install.sh)
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"
echo "==> SelfNote kurulum dizini: $APP_DIR"

# ---------------------------------------------------------------------------
# 1) Node.js 22 (node:sqlite icin gerekli)
# ---------------------------------------------------------------------------
NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -e 'console.log(process.versions.node.split(".")[0])')"
  if [ "$NODE_MAJOR" -ge 22 ]; then NEED_NODE=0; fi
fi

if [ "$NEED_NODE" = "1" ]; then
  echo "==> Node.js 22 kuruluyor..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
echo "==> Node surumu: $(node -v)"

# ---------------------------------------------------------------------------
# 2) Bagimliliklar
# ---------------------------------------------------------------------------
mkdir -p data
if [ -f package-lock.json ]; then
  echo "==> npm ci --omit=dev"
  npm ci --omit=dev
else
  echo "==> npm install --omit=dev"
  npm install --omit=dev
fi

# ---------------------------------------------------------------------------
# 3) .env (yoksa guclu JWT_SECRET ile olustur)
# ---------------------------------------------------------------------------
if [ ! -f .env ]; then
  if [ -f .env.example ]; then
    cp .env.example .env
  else
    printf 'PORT=3000\nJWT_SECRET=%s\nDB_PATH=./data/selfnote.db\nNODE_ENV=production\nADMIN_USERNAMES=\nADMIN_TZ_OFFSET=3\n' "$(openssl rand -hex 32)" > .env
  fi
  SECRET="$(openssl rand -hex 32)"
  sed -i "s|^JWT_SECRET=.*|JWT_SECRET=${SECRET}|" .env
  chmod 600 .env
  echo "==> .env olusturuldu (JWT_SECRET otomatik uretildi)."
  echo "==> PORT, DB_PATH ve /admin erisimi icin ADMIN_USERNAMES degerlerini duzenleyebilirsiniz."
else
  echo "==> .env zaten var, korunuyor."
fi

# ---------------------------------------------------------------------------
# 4) systemd servisi (Ubuntu/Debian'da otomatik baslatma)
# ---------------------------------------------------------------------------
if [ -d /etc/systemd/system ] && [ "$(id -u)" -eq 0 ]; then
  NODE_BIN="$(command -v node)"
  cat > /etc/systemd/system/selfnote.service <<EOF
[Unit]
Description=SelfNote Not ve Gorev Uygulamasi
After=network.target

[Service]
Type=simple
WorkingDirectory=${APP_DIR}
ExecStart=${NODE_BIN} --experimental-sqlite src/server.js
Restart=always
RestartSec=3
Environment=NODE_ENV=production
SyslogIdentifier=selfnote

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable selfnote
  systemctl restart selfnote
  echo "==> systemd servisi kuruldu ve yeniden baslatildi: selfnote"
else
  echo "==> systemd kurulumu atlandi. Test icin: node --experimental-sqlite src/server.js"
fi

# ---------------------------------------------------------------------------
# 5) Saglik kontrolu
# ---------------------------------------------------------------------------
APP_PORT="3000"
if [ -f .env ]; then
  ENV_PORT="$(grep -E '^PORT=' .env | tail -n1 | cut -d= -f2 | tr -d '\r' | xargs || true)"
  if [ -n "$ENV_PORT" ]; then
    APP_PORT="$ENV_PORT"
  fi
fi

sleep 2
if curl -fs "http://127.0.0.1:${APP_PORT}/api/health"; then
  echo ""
  echo "=========================================================="
  echo " SelfNote calisiyor: http://VPS_IP_ADRESINIZ:${APP_PORT}"
  echo " Loglar icin  : sudo journalctl -u selfnote -f"
  echo " Yeniden baslatmak icin: sudo systemctl restart selfnote"
  echo "=========================================================="
else
  echo "!! Saglik kontrolu basarisiz. Loglar: sudo journalctl -u selfnote -e"
  exit 1
fi
