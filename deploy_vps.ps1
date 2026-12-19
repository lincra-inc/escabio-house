param(
    [string]$ServerIp = "130.94.106.209",
    [string]$User = "root",
    [int]$Port = 22
)

$ErrorActionPreference = "Stop"

Write-Host "1/3 Subiendo backend al VPS ($User@$ServerIp)..." -ForegroundColor Yellow
ssh -p $Port "$User@$ServerIp" "mkdir -p /opt/ruleta"
scp -P $Port "$PSScriptRoot\backend\*" "$User@${ServerIp}:/opt/ruleta/"

Write-Host "2/3 Compilando backend C++14 en el VPS..." -ForegroundColor Yellow
ssh -p $Port "$User@$ServerIp" "cd /opt/ruleta && chmod +x build.sh && ./build.sh"

Write-Host "3/3 Configurando servicio systemd..." -ForegroundColor Yellow
ssh -p $Port "$User@$ServerIp" "cp /opt/ruleta/ruleta.service /etc/systemd/system/ruleta.service && systemctl daemon-reload && systemctl enable --now ruleta && systemctl status ruleta --no-pager"

Write-Host "Listo. Recorda editar /etc/systemd/system/ruleta.service para cambiar RULETA_ADMIN_KEY." -ForegroundColor Green
