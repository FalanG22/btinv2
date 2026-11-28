#!/usr/bin/env bash
# Actualiza la app y el agente en el servidor a partir de un paquete (tar) del código.
# Uso (lo llama deploy-wms.ps1): bash server-update.sh /ruta/al/paquete.tar
# Compila la versión nueva mientras la anterior sigue funcionando y recién después cambia.
set -euo pipefail
B="$HOME/btscinv"
PKG="$1"
export PATH="$B/node/bin:$PATH"
export NODE_OPTIONS="--max-old-space-size=1536"

rm -rf "$B/release.new" && mkdir -p "$B/release.new"
tar -xf "$PKG" -C "$B/release.new"
# Configuración (credenciales) fuera del código, enlazada en cada versión.
ln -sf "$B/config/app.env.local" "$B/release.new/.env.local"
ln -sf "$B/config/agent.env" "$B/release.new/sql-agent/.env"

echo "== Instalando dependencias y compilando la app (puede tardar varios minutos)..."
cd "$B/release.new" && npm ci --no-audit --no-fund && npm run build
echo "== Instalando dependencias y compilando el agente (tsc -> dist/)..."
cd "$B/release.new/sql-agent" && npm ci --no-audit --no-fund && npm run build

echo "== Cambiando a la versión nueva..."
systemctl --user stop btscinv-app.service btscinv-agent.service 2>/dev/null || true
rm -rf "$B/release.old"
[ -d "$B/app" ] && mv "$B/app" "$B/release.old"
mv "$B/release.new" "$B/app"
mkdir -p "$HOME/.config/systemd/user"
cp "$B/app/deploy/systemd/"*.service "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable --now btscinv-agent.service btscinv-app.service
rm -f "$PKG"
echo "== Listo. Versión anterior guardada en $B/release.old"
