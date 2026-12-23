# Démarre toute la démonstration AutoScaleLab, sauf k6 (à lancer à la main).
#
#   .\start-demo.ps1              démarre, vérifie, puis ouvre le dashboard
#   .\start-demo.ps1 -NoBrowser   sans ouvrir le navigateur
#
# Ordre : Docker > Swarm + Nginx > exporteur > Prometheus > AutoScaler > dashboard.
# Un composant déjà démarré est réutilisé et ne sera pas arrêté par stop-demo.ps1.
# Les composants démarrés ici sont notés dans .demo\state.json, leurs logs sont dans .demo\.

param([switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$Root      = $PSScriptRoot
$DemoDir   = Join-Path $Root '.demo'
$StateFile = Join-Path $DemoDir 'state.json'

$Stack          = 'autoscalelab'
$Service        = 'autoscalelab_app'
$PrometheusName = 'autoscalelab-prometheus-startdemo'   # réservé à ce script
$PrometheusYml  = Join-Path $Root 'monitoring\prometheus.yml'
$MaxReplicas    = 3
# Paramètres validés lors des démonstrations réelles (README, section 5).
# Seuils et cooldown : ceux de application.properties, sans changement.
$AutoscalerArgs = "--spring.profiles.active=swarm --autoscaler.max-replicas=$MaxReplicas --autoscaler.docker.timeout-seconds=20"

# --- Affichage -------------------------------------------------------------

function Write-Step($text) { Write-Host "`n$text" -ForegroundColor Cyan }
function Write-Ok($text)   { Write-Host "  [OK] $text" -ForegroundColor Green }
function Write-Note($text) { Write-Host "  [!]  $text" -ForegroundColor Yellow }

# --- Outils ----------------------------------------------------------------

# Exécute un programme et retourne sa sortie (stderr compris) ; le code de
# retour est dans $LASTEXITCODE. Évite que PowerShell 5.1 prenne stderr pour une erreur.
function Invoke-Native([string]$exe, [string[]]$arguments) {
    $ErrorActionPreference = 'Continue'
    & $exe @arguments 2>&1 | ForEach-Object { "$_" }
}

function Invoke-Docker([string[]]$arguments, [string]$failure) {
    $output = Invoke-Native 'docker' $arguments
    if ($LASTEXITCODE -ne 0) { throw "$failure`n$($output -join "`n")" }
    $output
}

# Réponse HTTP (JSON déjà converti), ou $null si le service ne répond pas correctement.
function Get-Http([string]$url) {
    try { Invoke-RestMethod $url -TimeoutSec 12 } catch { $null }
}

# Contenu brut d'une page, ou "" si elle ne répond pas.
function Get-Page([string]$url) {
    try { "$((Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 12).Content)" } catch { '' }
}

# Décrit ce qui écoute sur un port, ou $null si le port est libre.
function Get-PortOwner([int]$port) {
    $listeners = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    if (-not $listeners) { return $null }
    $container = Invoke-Native 'docker' @('ps', '--filter', "publish=$port", '--format', '{{.Names}}')
    if ($LASTEXITCODE -eq 0 -and $container) { return "conteneur Docker $($container -join ', ')" }
    $names = $listeners.OwningProcess | Sort-Object -Unique | ForEach-Object {
        "$((Get-Process -Id $_ -ErrorAction SilentlyContinue).ProcessName) (PID $_)"
    }
    $names -join ', '
}

# --- État : ce que ce script a démarré -------------------------------------

$State = @{}
if (Test-Path $StateFile) {
    try {
        (Get-Content $StateFile -Raw -Encoding UTF8 | ConvertFrom-Json).PSObject.Properties |
            ForEach-Object { $State[$_.Name] = $_.Value }
    } catch {
        Write-Host "Fichier illisible : $StateFile`n$($_.Exception.Message)" -ForegroundColor Red
        exit 1
    }
}

function Save-State { $State | ConvertTo-Json | Set-Content $StateFile -Encoding UTF8 }

# Annonce un composant réutilisé, en précisant s'il vient d'un lancement précédent.
function Write-Reused([string]$key, [string]$label) {
    $entry = $State[$key]
    $mine = $false
    if ($entry.Id) { $mine = $true }
    elseif ($entry.ProcessId) {
        $process = Get-Process -Id $entry.ProcessId -ErrorAction SilentlyContinue
        $mine = $process -and "$($process.StartTime.ToUniversalTime().Ticks)" -eq $entry.StartTicks
    }
    if ($mine) {
        Write-Ok "$label déjà démarré par start-demo.ps1"
    } else {
        if ($entry) { $State.Remove($key); Save-State }
        Write-Ok "$label déjà démarré ailleurs : réutilisé, stop-demo.ps1 n'y touchera pas"
    }
}

# --- Démarrage et attente --------------------------------------------------

# Répète le test jusqu'à ce qu'il réussisse. Échoue aussitôt si le processus s'arrête.
function Wait-Ready([string]$label, [int]$seconds, [scriptblock]$test, $process) {
    $deadline = (Get-Date).AddSeconds($seconds)
    while ($true) {
        if ($process -and $process.HasExited) { throw "$label s'est arrêté pendant son démarrage." }
        if (& $test) { return }
        if ((Get-Date) -gt $deadline) { throw "$label ne répond pas correctement après $seconds s." }
        Start-Sleep -Seconds 2
    }
}

# Lance un programme sans fenêtre, le note dans l'état et attend qu'il réponde.
# En cas d'échec, il est arrêté et la fin de ses logs est affichée.
function Start-Program([string]$key, [string]$label, [string]$exe, [string]$arguments,
                       [string]$directory, [int]$seconds, [scriptblock]$test) {
    $log = Join-Path $DemoDir "$key.log"
    $errorLog = Join-Path $DemoDir "$key.err.log"
    $process = Start-Process $exe -ArgumentList $arguments -WorkingDirectory $directory `
        -WindowStyle Hidden -PassThru -RedirectStandardOutput $log -RedirectStandardError $errorLog
    try {
        $State[$key] = @{
            ProcessId  = $process.Id
            StartTicks = "$($process.StartTime.ToUniversalTime().Ticks)"
        }
        Save-State
        Wait-Ready $label $seconds $test $process
    } catch {
        $null = Invoke-Native 'taskkill' @('/PID', "$($process.Id)", '/T', '/F')
        $State.Remove($key); Save-State
        $tail = Get-Content $log, $errorLog -Tail 15 -Encoding UTF8 -ErrorAction SilentlyContinue
        throw "$($_.Exception.Message)`nLogs : $log`n$($tail -join "`n")"
    }
    Write-Ok "$label démarré (PID $($process.Id))"
}

# --- Tests de disponibilité ------------------------------------------------

# 127.0.0.1 et non localhost : voir swarm/verify-stack.sh
function Test-Nginx { (Get-Page 'http://127.0.0.1:8080') -match 'Welcome to nginx' }

function Get-ExporterMetrics {
    $metrics = "$(Get-Http 'http://127.0.0.1:8000/metrics')"
    if ($metrics -match "autoscalelab_exporter_containers\{service=`"$Service`"\} (\d+)") { [int]$Matches[1] }
}

function Get-ExporterTarget {
    (Get-Http 'http://127.0.0.1:9090/api/v1/targets?state=active').data.activeTargets |
        Where-Object { $_.labels.job -eq 'docker-exporter' -and $_.scrapeUrl -eq 'http://host.docker.internal:8000/metrics' }
}

function Test-Autoscaler($status) {
    $status.application -eq 'AutoScaleLab' -and $status.mode -eq 'DOCKER' -and
        $status.service -eq $Service -and $status.maxReplicas -eq $MaxReplicas -and $status.schedulerEnabled
}

function Test-Dashboard { (Get-Page 'http://localhost:5173/') -match '<title>[^<]*AutoScaleLab' }

# --- Étapes ----------------------------------------------------------------

function Start-Demo {
    Write-Step '1/7 Outils'
    foreach ($tool in 'docker', 'java', 'python', 'node') {
        if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool est introuvable dans le PATH." }
    }
    # Vrais exécutables, sans lanceur intermédiaire : le PID noté est celui du programme.
    $settings = (Invoke-Native 'java' @('-XshowSettings:properties', '-version')) -join "`n"
    if ($settings -notmatch 'java\.home = (.+)') { throw "Java ne répond pas :`n$settings" }
    $java = Join-Path $Matches[1].Trim() 'bin\java.exe'
    if ($settings -notmatch 'java\.specification\.version = (\d+)' -or [int]$Matches[1] -lt 21) {
        throw 'Java 21 ou plus est nécessaire.'
    }
    $python = Invoke-Native 'python' @('-c', 'import sys; print(sys.executable)') | Select-Object -Last 1
    if ($LASTEXITCODE -ne 0) { throw "Python ne répond pas : $python" }
    $node = (Get-Command node).Source
    Write-Ok 'Docker, Java, Python et Node.js trouvés'
    if (-not (Get-Command k6 -ErrorAction SilentlyContinue)) { Write-Note 'k6 est introuvable : il faudra l''installer pour lancer la charge.' }
    $freeMb = [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024)
    if ($freeMb -lt 1500) { Write-Note "Seulement $freeMb Mo de RAM libre : fermez les applications lourdes avant k6." }

    Write-Step '2/7 Docker'
    $null = Invoke-Native 'docker' @('version', '--format', '{{.Server.Version}}')
    if ($LASTEXITCODE -ne 0) {
        Write-Host '  Démarrage de Docker Desktop (1 à 3 minutes)...'
        $null = Invoke-Native 'docker' @('desktop', 'start')
        Wait-Ready 'Docker Desktop' 180 {
            $null = Invoke-Native 'docker' @('version', '--format', '{{.Server.Version}}'); $LASTEXITCODE -eq 0
        }
    }
    Write-Ok 'Docker répond'

    # Tous les ports sont contrôlés avant de démarrer quoi que ce soit.
    Write-Step '3/7 Composants déjà démarrés et ports'
    $conflicts = @()

    $serviceInfo = Invoke-Native 'docker' @('service', 'inspect', $Service, '--format', '{{.ID}} {{.Spec.Mode.Replicated.Replicas}}')
    $hasService = $LASTEXITCODE -eq 0
    if ($hasService) {
        $serviceId, $replicas = "$serviceInfo".Split(' ')
        if ([int]$replicas -eq 0) { $conflicts += "$Service est à 0 réplica. Lancez : docker service scale $Service=1" }
    } elseif ($owner = Get-PortOwner 8080) { $conflicts += "Port 8080 (Nginx) occupé par $owner" }

    $hasExporter = $false
    if ($owner = Get-PortOwner 8000) {
        $hasExporter = $null -ne (Get-ExporterMetrics)
        if (-not $hasExporter) { $conflicts += "Port 8000 (exporteur) occupé par $owner" }
    }

    $hasPrometheus = $false
    if ($owner = Get-PortOwner 9090) {
        $hasPrometheus = $null -ne (Get-ExporterTarget)
        if (-not $hasPrometheus) { $conflicts += "Port 9090 (Prometheus) occupé par $owner, sans la configuration du projet" }
    }

    $hasAutoscaler = $false
    if ($owner = Get-PortOwner 8085) {
        $status = Get-Http 'http://127.0.0.1:8085/api/status'
        $hasAutoscaler = Test-Autoscaler $status
        if (-not $hasAutoscaler) {
            $detail = if ($status.application -eq 'AutoScaleLab') {
                " : AutoScaler avec d'autres paramètres (mode $($status.mode), max $($status.maxReplicas) au lieu de DOCKER, max $MaxReplicas)"
            }
            $conflicts += "Port 8085 (AutoScaler) occupé par $owner$detail"
        }
    }

    $hasDashboard = $false
    if ($owner = Get-PortOwner 5173) {
        $hasDashboard = Test-Dashboard
        if (-not $hasDashboard) { $conflicts += "Port 5173 (dashboard) occupé par $owner" }
    }

    if ($conflicts) {
        throw "Rien n'a été démarré. À corriger d'abord :`n  - $($conflicts -join "`n  - ")"
    }
    Write-Ok 'Aucun conflit'

    Write-Step '4/7 Swarm et Nginx'
    $swarm = "$(Invoke-Docker @('info', '--format', '{{.Swarm.LocalNodeState}} {{.Swarm.ControlAvailable}}') 'État de Swarm illisible.')"
    if ($swarm -eq 'inactive false') {
        $null = Invoke-Docker @('swarm', 'init') "Swarm n'a pas pu être initialisé."
        Write-Ok 'Swarm initialisé'
    } elseif ($swarm -ne 'active true') { throw "Swarm n'est pas utilisable sur ce PC (état : $swarm)." }

    if ($hasService) {
        # Pas de nouveau déploiement : docker-stack.yml remettrait le service à 1 réplica.
        if ($State['stack'] -and $State['stack'].Id -ne $serviceId) { $State.Remove('stack'); Save-State }
        Write-Reused 'stack' "Service $Service"
        if ([int]$replicas -gt 1) { Write-Note "$replicas réplicas : attendez que l'AutoScaler revienne à 1 avant de lancer k6." }
    } else {
        $null = Invoke-Docker @('stack', 'deploy', '-c', (Join-Path $Root 'swarm\docker-stack.yml'), $Stack) 'Le déploiement de la stack a échoué.'
        $State['stack'] = @{ Id = "$(Invoke-Docker @('service', 'inspect', $Service, '--format', '{{.ID}}') 'Service introuvable après le déploiement.')" }
        Save-State
        Write-Ok "Stack $Stack déployée"
    }
    Wait-Ready 'Nginx (http://localhost:8080)' 90 { Test-Nginx }
    Write-Ok 'Nginx répond sur http://localhost:8080'

    Write-Step '5/7 Exporteur et Prometheus'
    if ($hasExporter) { Write-Reused 'exporter' 'Exporteur' }
    else { Start-Program 'exporter' 'Exporteur' $python '-u monitoring\docker_exporter.py' $Root 40 { (Get-ExporterMetrics) -ge 1 } }
    Wait-Ready "L'exporteur (mesure des réplicas)" 40 { (Get-ExporterMetrics) -ge 1 }

    if ($hasPrometheus) {
        if ($State['prometheus']) {
            $running = Invoke-Native 'docker' @('ps', '-q', '--no-trunc', '--filter', "id=$($State['prometheus'].Id)")
            if (-not $running) { $State.Remove('prometheus'); Save-State }
        }
        Write-Reused 'prometheus' 'Prometheus'
    } else {
        # Conteneur neuf, propre à ce script : d'anciennes mesures fausseraient le CPU moyen.
        $null = Invoke-Native 'docker' @('rm', '-f', '-v', $PrometheusName)
        $id = Invoke-Docker @('create', '--name', $PrometheusName, '-p', '9090:9090', '-v', "${PrometheusYml}:/etc/prometheus/prometheus.yml:ro", 'prom/prometheus') "Prometheus n'a pas pu être créé." | Select-Object -Last 1
        $State['prometheus'] = @{ Id = "$id" }; Save-State
        $null = Invoke-Docker @('start', $PrometheusName) "Prometheus n'a pas pu démarrer."
        Write-Ok "Prometheus démarré (conteneur $PrometheusName)"
    }
    Write-Host '  Attente de la première mesure (15 à 30 s)...'
    Wait-Ready 'Prometheus (cible docker-exporter UP)' 90 { (Get-ExporterTarget).health -eq 'up' }
    Write-Ok 'Prometheus reçoit les mesures de l''exporteur'
    # Après un redémarrage, Prometheus compte encore 5 min les réplicas disparus : la moyenne serait fausse.
    $count = (Get-Http "http://127.0.0.1:9090/api/v1/query?query=count(docker_container_cpu_percent{service=%22$Service%22})").data.result
    if ($count -and [int]$count[0].value[1] -gt (Get-ExporterMetrics)) {
        Write-Note 'Prometheus garde des mesures d''anciens réplicas : attendez 5 minutes avant de lancer k6.'
    }

    Write-Step '6/7 AutoScaler en mode réel'
    if ($hasAutoscaler) { Write-Reused 'autoscaler' 'AutoScaler' }
    else {
        Write-Host '  Compilation...'
        $autoscalerDir = Join-Path $Root 'autoscaler'
        $build = @('-B', '-q', '-f', (Join-Path $autoscalerDir 'pom.xml'), '-Dmaven.test.skip=true', 'package')
        $output = Invoke-Native (Join-Path $autoscalerDir 'mvnw.cmd') (@('-o') + $build)   # -o : sans Internet
        if ($LASTEXITCODE -ne 0) { $output = Invoke-Native (Join-Path $autoscalerDir 'mvnw.cmd') $build }
        if ($LASTEXITCODE -ne 0) { throw "La compilation de l'AutoScaler a échoué :`n$(($output | Select-Object -Last 20) -join "`n")" }
        $jar = Get-ChildItem (Join-Path $autoscalerDir 'target\autoscaler-*.jar') | Select-Object -First 1
        Start-Program 'autoscaler' 'AutoScaler' $java "-jar `"$($jar.FullName)`" $AutoscalerArgs" $autoscalerDir 90 {
            Test-Autoscaler (Get-Http 'http://127.0.0.1:8085/api/status')
        }
    }
    # Un premier cycle avec une mesure réelle prouve que toute la chaîne fonctionne.
    Wait-Ready 'Le premier cycle de l''AutoScaler' 60 { $null -ne (Get-Http 'http://127.0.0.1:8085/api/status').lastDecision.cpu }
    $status = Get-Http 'http://127.0.0.1:8085/api/status'
    Write-Ok ("Mode {0}, {1} à {2} réplicas, seuils {3} % / {4} %, cooldown {5} s" -f $status.mode, $status.minReplicas,
        $status.maxReplicas, $status.cpuHigh, $status.cpuLow, $status.cooldownSeconds)

    Write-Step '7/7 Dashboard'
    if ($hasDashboard) { Write-Reused 'dashboard' 'Dashboard' }
    else {
        $dashboardDir = Join-Path $Root 'dashboard'
        $vite = Join-Path $dashboardDir 'node_modules\vite\bin\vite.js'
        if (-not (Test-Path $vite)) {
            Write-Host '  Installation des dépendances (première fois)...'
            $output = Invoke-Native 'npm.cmd' @('ci', '--prefix', $dashboardDir)
            if ($LASTEXITCODE -ne 0) { throw "npm ci a échoué :`n$(($output | Select-Object -Last 20) -join "`n")" }
        }
        # Équivaut à « npm run dev », sans processus intermédiaire.
        Start-Program 'dashboard' 'Dashboard' $node "`"$vite`"" $dashboardDir 60 { Test-Dashboard }
    }
    Wait-Ready 'Le dashboard (liaison avec l''AutoScaler)' 30 { (Get-Http 'http://localhost:5173/api/status').application -eq 'AutoScaleLab' }
    Write-Ok 'Dashboard relié à l''AutoScaler'
}

$null = New-Item -ItemType Directory -Force $DemoDir
try {
    Start-Demo
} catch {
    Write-Host "`nECHEC : $($_.Exception.Message)" -ForegroundColor Red
    if ($State.Count) {
        Write-Host "`nLes composants déjà démarrés restent actifs : corrigez puis relancez .\start-demo.ps1," -ForegroundColor Yellow
        Write-Host 'ou arrêtez-les avec .\stop-demo.ps1.' -ForegroundColor Yellow
    }
    exit 1
}

if (-not $NoBrowser) { Start-Process 'http://localhost:5173' }

Write-Host "`nDémonstration prête : http://localhost:5173" -ForegroundColor Green
Write-Host "Lancer la charge :  k6 run load-testing/ramp-test.js"
Write-Host "Tout arrêter     :  .\stop-demo.ps1"
