# Puesta en marcha local completa: crea .env si falta y levanta todo el sistema.
# Uso: powershell -ExecutionPolicy Bypass -File scripts/start.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

function New-Secret([int]$Bytes) {
    $buffer = New-Object byte[] $Bytes
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($buffer)
    $rng.Dispose()
    -join ($buffer | ForEach-Object { $_.ToString('x2') })
}

if (-not (Test-Path .env)) {
    $lines = foreach ($line in (Get-Content .env.example -Encoding UTF8)) {
        if ($line -eq 'DEMO_PATIENT_PASSWORD=') { $line + (New-Secret 8) }
        elseif ($line -notlike '#*' -and $line -match '^(.*?=.*?)REEMPLAZAR_') { $Matches[1] + (New-Secret 24) }
        else { $line }
    }
    # Sin BOM: Compose no reconoceria la primera variable.
    [System.IO.File]::WriteAllText((Join-Path (Get-Location).Path '.env'), (($lines -join "`n") + "`n"))
    Write-Host 'Se creo .env con claves locales aleatorias.'
}

docker compose up -d --build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host 'Esperando a que el portal responda...'
# Turnos (dos instancias), Pacientes, Medicos, Historia clinica, Notificaciones y el portal.
$urls = @(8081, 8091, 8082, 8083, 8084, 8085 | ForEach-Object { "http://127.0.0.1:$_/healthz" })
$urls += 'http://127.0.0.1:5173/api/medicos/search'
for ($i = 0; $i -lt 90; $i++) {
    try {
        foreach ($url in $urls) { Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 $url | Out-Null }
        Write-Host 'Portal listo: http://127.0.0.1:5173'
        Write-Host 'Cuentas demo en README.md; su clave es DEMO_PATIENT_PASSWORD, en .env.'
        exit 0
    } catch { Start-Sleep -Seconds 2 }
}
Write-Host 'El portal no respondio a tiempo. Revisar: docker compose ps; docker compose logs'
exit 1
