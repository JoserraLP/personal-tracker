param(
    [int]$BatchSize = 3,
    [int]$MaxRounds = 10,
    [string]$Agent = "orchestrator"
)

$ErrorActionPreference = "Stop"

# Comprueba que estamos en la rama dev
$currentBranch = (git branch --show-current).Trim()
if ($currentBranch -ne "dev") {
    Write-Error "Debes estar en la rama 'dev' antes de ejecutar el bucle (rama actual: '$currentBranch')."
    exit 1
}

for ($round = 1; $round -le $MaxRounds; $round++) {
    # Consulta issues abiertas en GitHub
    $openJson = gh issue list --state open --json number,title,labels
    $openIssues = $openJson | ConvertFrom-Json

    if (-not $openIssues -or $openIssues.Count -eq 0) {
        Write-Host "`n[OK] No quedan issues abiertas en GitHub. Todas las tareas estan completadas." -ForegroundColor Green
        break
    }

    # Filtra las issues con etiqueta 'ready'
    $readyIssues = $openIssues | Where-Object {
        $_.labels.name -contains "ready"
    }

    if (-not $readyIssues -or $readyIssues.Count -eq 0) {
        Write-Warning "Quedan $($openIssues.Count) issues abiertas, pero ninguna tiene la etiqueta 'ready' (revisa dependencias bloqueadas)."
        break
    }

    Write-Host "`n==========================================" -ForegroundColor Cyan
    Write-Host "Ronda $round | Abiertas: $($openIssues.Count) | Ready: $($readyIssues.Count)" -ForegroundColor Cyan
    Write-Host "==========================================" -ForegroundColor Cyan

    $prompt = @"
Ejecuta `/next-issue` para completar las siguientes $BatchSize issues `ready` pendientes.

Reglas operativas:
- Todo el codigo, identificadores, rutas y commits en INGLES; textos de interfaz de usuario en ESPANOL (es-ES) con codificacion UTF-8 sin BOM.
- Respeta las reglas owner-only limpias en firestore.rules (sin funciones isValid*()).
- Sincroniza tasks.md al cerrar cada issue y no ejecutes git push.
- Detente tras cerrar $BatchSize issues (o antes si no quedan mas issues ready) y muestra un resumen breve.
"@

    # Cada invocacion de 'opencode run' crea una sesion nueva y limpia
    opencode run --agent $Agent $prompt

    if ($LASTEXITCODE -ne 0) {
        Write-Error "OpenCode termino con codigo de error $LASTEXITCODE en la ronda $round. Deteniendo el bucle para revision."
        exit $LASTEXITCODE
    }

    # Limpia diferencias fantasma de fin de linea (CRLF -> LF) en tasks.md si no hay cambios reales
    $diffCheck = git diff --ignore-cr-at-eol -- tasks.md
    if ([string]::IsNullOrWhiteSpace($diffCheck)) {
        git checkout -- tasks.md 2>$null
    }

    Start-Sleep -Seconds 3
}