#!/usr/bin/env bash
# Monitor de BTSCINV (lo ejecuta el timer de usuario btscinv-monitor.timer cada minuto).
# - Revisa la app (GET /login en 127.0.0.1:9002) y el agente (GET /api/health en 127.0.0.1:3050).
# - Registra solo los fallos y las recuperaciones en ~/btscinv/logs/monitor.log (lo rota rotate-logs.sh).
# - Si un servicio falla 3 veces seguidas, lo reinicia (systemctl --user restart) y vuelve a contar.
# - No envía nada fuera del servidor: solo conexiones a 127.0.0.1.
# - No hace nada mientras hay un deploy en curso (~/btscinv/release.new) o si existe ~/btscinv/monitor.pause.
# - No reinicia un servicio detenido a mano (estado "inactive").
set -u
B="$HOME/btscinv"
LOG="$B/logs/monitor.log"
STATE="$B/logs/.monitor-state"
LIMIT=3
mkdir -p "$B/logs"
umask 077

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }

[ -e "$B/monitor.pause" ] && exit 0
[ -d "$B/release.new" ] && exit 0   # deploy en curso (server-update.sh)

# GET por HTTP/1.0 con bash puro (/dev/tcp); imprime el código de estado o nada si no hubo respuesta.
http_status() { # puerto ruta [header]
  local port="$1" path="$2" header="${3:-}"
  timeout 10 bash -c '
    exec 3<>/dev/tcp/127.0.0.1/'"$port"' || exit 1
    printf "GET %s HTTP/1.0\r\nHost: 127.0.0.1\r\n%s\r\n" "$1" "$2" >&3
    IFS= read -r line <&3 && echo "$line" | awk "{print \$2}"
  ' _ "$path" "$header" 2>/dev/null
}

# Contadores de fallos seguidos (formato: "app N\nagent N").
declare -A fails=([app]=0 [agent]=0)
if [ -f "$STATE" ]; then while read -r k v; do [ -n "${k:-}" ] && fails[$k]=$v; done < "$STATE"; fi

check() { # nombre servicio estado_obtenido detalle
  local name="$1" unit="$2" status="$3" detail="$4"
  if [ "$status" = "200" ]; then
    [ "${fails[$name]}" -gt 0 ] && log "OK    $name recuperado después de ${fails[$name]} fallo(s)"
    fails[$name]=0
    return
  fi
  fails[$name]=$(( ${fails[$name]} + 1 ))
  log "FALLA $name (${fails[$name]}/$LIMIT): ${detail}"
  if [ "${fails[$name]}" -ge "$LIMIT" ]; then
    local st; st=$(systemctl --user is-active "$unit" 2>/dev/null)
    if [ "$st" = "inactive" ]; then
      log "AVISO $name: $unit está detenido a mano (inactive); no se reinicia"
    else
      log "REINICIO $name: systemctl --user restart $unit (estado previo: $st)"
      systemctl --user restart "$unit" >> "$LOG" 2>&1 || log "ERROR al reiniciar $unit"
    fi
    fails[$name]=0
  fi
}

# App
s=$(http_status 9002 /login)
check app btscinv-app.service "${s:-}" "GET /login -> ${s:-sin respuesta}"

# Agente (el token se lee del .env y no se registra)
TOK=$(grep '^API_SECRET_TOKEN=' "$B/config/agent.env" 2>/dev/null | cut -d= -f2- | tr -d '"\r')
s=$(http_status 3050 /api/health "Authorization: Bearer $TOK"$'\r\n')
unset TOK
if [ "${s:-}" = "500" ]; then
  # El agente responde pero no llega al MySQL: reiniciarlo no lo arregla; se registra y no cuenta para reinicio.
  log "FALLA agent: /api/health -> 500 (MySQL desconectado; no se reinicia el agente)"
  s=200
fi
check agent btscinv-agent.service "${s:-}" "GET /api/health -> ${s:-sin respuesta}"

printf 'app %s\nagent %s\n' "${fails[app]}" "${fails[agent]}" > "$STATE"
