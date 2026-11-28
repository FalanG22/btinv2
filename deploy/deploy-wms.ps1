# Publica la versión actual (rama/commit en el que estés) en el servidor wms.
# Uso, desde la carpeta del proyecto:  powershell -File deploy\deploy-wms.ps1
# Requiere la clave SSH ~/.ssh/btscinv_deploy autorizada en el servidor.
param(
    [string]$Server = "lsplacona@192.168.171.185",
    [string]$Key = "$env:USERPROFILE\.ssh\btscinv_deploy"
)
$ErrorActionPreference = "Stop"
$pkg = Join-Path $env:TEMP "btscinv-release.tar"
git archive --format=tar -o $pkg HEAD
if ($LASTEXITCODE -ne 0) { throw "git archive falló" }
scp -i $Key -o BatchMode=yes $pkg deploy/server-update.sh "${Server}:btscinv/"
if ($LASTEXITCODE -ne 0) { throw "scp falló" }
ssh -i $Key -o BatchMode=yes $Server "bash ~/btscinv/server-update.sh ~/btscinv/btscinv-release.tar"
if ($LASTEXITCODE -ne 0) { throw "La actualización en el servidor falló (la versión anterior sigue activa si no llegó a cambiar)" }
Remove-Item $pkg
Write-Host "Publicado. App: http://192.168.171.185:9002"
