# Arrête uniquement les composants démarrés par start-demo.ps1 (liste : .demo\state.json).
#
#   .\stop-demo.ps1
#
# Docker Desktop et Swarm restent actifs. Le conteneur Prometheus créé par
# start-demo.ps1 est supprimé avec ses mesures : la démonstration suivante repart de zéro.

$ErrorActionPreference = 'Stop'

$StateFile = Join-Path $PSScriptRoot '.demo\state.json'
$Stack     = 'autoscalelab'
$Service   = 'autoscalelab_app'

function Write-Ok($text)   { Write-Host "  [OK] $text" -ForegroundColor Green }
function Write-Note($text) { Write-Host "  [!]  $text" -ForegroundColor Yellow }

function Invoke-Native([string]$exe, [string[]]$arguments) {
    $ErrorActionPreference = 'Continue'
    & $exe @arguments 2>&1 | ForEach-Object { "$_" }
}

if (-not (Test-Path $StateFile)) {
    Write-Host 'Rien à arrêter : aucun composant démarré par start-demo.ps1.'
    exit 0
}

$State = @{}
try {
    (Get-Content $StateFile -Raw -Encoding UTF8 | ConvertFrom-Json).PSObject.Properties |
        ForEach-Object { $State[$_.Name] = $_.Value }
} catch {
    Write-Host "Fichier illisible, rien n'a été arrêté : $StateFile`n$($_.Exception.Message)" -ForegroundColor Red
    exit 1
}

function Stop-Program([string]$key, [string]$label) {
    $entry = $State[$key]
    if (-not $entry) { return }
    $process = Get-Process -Id $entry.ProcessId -ErrorAction SilentlyContinue
    # L'heure de démarrage évite d'arrêter un autre programme qui aurait repris le même PID.
    if ($process -and "$($process.StartTime.ToUniversalTime().Ticks)" -eq $entry.StartTicks) {
        $output = Invoke-Native 'taskkill' @('/PID', "$($process.Id)", '/T', '/F')
        if (-not $process.WaitForExit(10000)) { throw "$label (PID $($process.Id)) ne s'arrête pas : $output" }
        Write-Ok "$label arrêté"
    } else {
        Write-Ok "$label était déjà arrêté"
    }
    $State.Remove($key)
}

function Stop-Prometheus {
    if (-not $State['prometheus']) { return }
    $id = $State['prometheus'].Id
    $output = Invoke-Native 'docker' @('rm', '-f', '-v', $id)
    if ($LASTEXITCODE -ne 0 -and "$output" -notmatch 'No such container') { throw "Prometheus : $output" }
    Write-Ok 'Prometheus arrêté et supprimé'
    $State.Remove('prometheus')
}

function Stop-Stack {
    if (-not $State['stack']) { return }
    $id = Invoke-Native 'docker' @('service', 'inspect', $Service, '--format', '{{.ID}}')
    if ($LASTEXITCODE -ne 0 -and "$id" -notmatch 'no such service') { throw "Stack ${Stack} : $id" }
    if ($LASTEXITCODE -ne 0) {
        Write-Ok "Stack $Stack était déjà supprimée"
    } elseif ("$id" -ne $State['stack'].Id) {
        Write-Note "Le service $Service a été recréé depuis : il est laissé en place."
    } else {
        $output = Invoke-Native 'docker' @('stack', 'rm', $Stack)
        if ($LASTEXITCODE -ne 0) { throw "Stack ${Stack} : $output" }
        # La suppression est asynchrone : attendre la fin permet de relancer aussitôt.
        for ($i = 0; $i -lt 30; $i++) {
            $containers = Invoke-Native 'docker' @('ps', '-q', '--filter', "label=com.docker.swarm.service.name=$Service")
            $networks = Invoke-Native 'docker' @('network', 'ls', '-q', '--filter', "label=com.docker.stack.namespace=$Stack")
            if (-not $containers -and -not $networks) { break }
            Start-Sleep -Seconds 1
        }
        Write-Ok "Stack $Stack supprimée"
    }
    $State.Remove('stack')
}

Write-Host "Arrêt de la démonstration AutoScaleLab`n" -ForegroundColor Cyan
$hadAutoscaler = [bool]$State['autoscaler']
$failed = $false

# Ordre inverse du démarrage : l'AutoScaler ne doit plus agir quand le reste s'arrête.
foreach ($action in { Stop-Program 'dashboard' 'Dashboard' },
                    { Stop-Program 'autoscaler' 'AutoScaler' },
                    { Stop-Prometheus },
                    { Stop-Program 'exporter' 'Exporteur' },
                    { Stop-Stack }) {
    try { & $action } catch { $failed = $true; Write-Host "  [ECHEC] $($_.Exception.Message)" -ForegroundColor Red }
}

# Les composants non arrêtés restent dans l'état, pour pouvoir relancer ce script.
if ($State.Count) { $State | ConvertTo-Json | Set-Content $StateFile -Encoding UTF8 }
else { Remove-Item $StateFile }

if ($hadAutoscaler) {
    $replicas = Invoke-Native 'docker' @('service', 'inspect', $Service, '--format', '{{.Spec.Mode.Replicated.Replicas}}')
    if ($LASTEXITCODE -eq 0 -and [int]"$replicas" -gt 1) {
        Write-Note "$Service reste à $replicas réplicas. Pour revenir à 1 : docker service scale $Service=1"
    }
}

if ($failed) { Write-Host "`nCertains composants n'ont pas pu être arrêtés. Relancez .\stop-demo.ps1." -ForegroundColor Red; exit 1 }
Write-Host "`nTerminé." -ForegroundColor Green
