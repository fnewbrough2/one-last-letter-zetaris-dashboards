#Requires -Version 5.1
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$EnvFile = Join-Path $Root ".env"
if (Test-Path $EnvFile) {
    Get-Content $EnvFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $parts = $line.Split("=", 2)
            $k = $parts[0].Trim()
            $v = $parts[1].Trim().Trim('"').Trim("'")
            if (-not [Environment]::GetEnvironmentVariable($k)) {
                [Environment]::SetEnvironmentVariable($k, $v, "Process")
            }
        }
    }
}

if (-not $env:DASHBOARD_MODE)       { $env:DASHBOARD_MODE = "auto" }
if (-not $env:MASTER_PORT)          { $env:MASTER_PORT = "8500" }
if (-not $env:COMMAND_CENTRE_PORT)  { $env:COMMAND_CENTRE_PORT = "8510" }
if (-not $env:GLOBE_PORT)           { $env:GLOBE_PORT = "8528" }
if (-not $env:WORKSHOP_LEDGER_PORT) { $env:WORKSHOP_LEDGER_PORT = "8529" }
if (-not $env:STORM_CONSOLE_PORT)   { $env:STORM_CONSOLE_PORT = "8540" }
if (-not $env:ZETARIS_URL)          { $env:ZETARIS_URL = "http://localhost:3000" }

$PidDir = Join-Path $Root ".pids"
$LogDir = Join-Path $Root ".logs"
New-Item -ItemType Directory -Force -Path $PidDir, $LogDir | Out-Null

$Python = if (Get-Command python -ErrorAction SilentlyContinue) { "python" } else { "python3" }

function Start-Svc($Name, $Port, $ScriptArgs) {
    $PidFile = Join-Path $PidDir "$Name.pid"
    $OutLog  = Join-Path $LogDir "$Name.log"
    $ErrLog  = Join-Path $LogDir "$Name.err.log"
    if (Test-Path $PidFile) {
        $OldPid = Get-Content $PidFile
        if (Get-Process -Id $OldPid -ErrorAction SilentlyContinue) {
            Write-Host "  [skip] $Name already running (PID $OldPid, port $Port)"
            return
        }
    }
    $proc = Start-Process -FilePath $Python -ArgumentList $ScriptArgs -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog -WindowStyle Hidden -PassThru
    Set-Content -Path $PidFile -Value $proc.Id
    Write-Host "  [start] $Name (PID $($proc.Id), port $Port)"
}

Write-Host "Starting North Pole Observatory Dashboards (mode: $env:DASHBOARD_MODE)..."
Start-Svc "master"          $env:MASTER_PORT          @("dashboards/master/server.py", "--port", $env:MASTER_PORT)
Start-Svc "command-centre"  $env:COMMAND_CENTRE_PORT  @("dashboards/command-centre/server.py")
Start-Svc "globe"           $env:GLOBE_PORT           @("dashboards/globe/server.py", "--port", $env:GLOBE_PORT)
Start-Svc "workshop-ledger" $env:WORKSHOP_LEDGER_PORT @("dashboards/workshop-ledger/server.py", "--port", $env:WORKSHOP_LEDGER_PORT)
Start-Svc "storm-console"   $env:STORM_CONSOLE_PORT   @("dashboards/storm-console/kafka_telemetry.py", "--port", $env:STORM_CONSOLE_PORT)

function Wait-Health($Name, $Url) {
    for ($i = 0; $i -lt 30; $i++) {
        try {
            $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
            if ($resp.StatusCode -eq 200) { return }
        } catch {}
        Start-Sleep -Milliseconds 250
    }
    Write-Warning "  [WARN] $Name did not respond on $Url"
}

Write-Host "Waiting for health checks..."
Wait-Health "master"          "http://127.0.0.1:$($env:MASTER_PORT)/health"
Wait-Health "command-centre"  "http://127.0.0.1:$($env:COMMAND_CENTRE_PORT)/api/health"
Wait-Health "globe"           "http://127.0.0.1:$($env:GLOBE_PORT)/health"
Wait-Health "workshop-ledger" "http://127.0.0.1:$($env:WORKSHOP_LEDGER_PORT)/health"
Wait-Health "storm-console"   "http://127.0.0.1:$($env:STORM_CONSOLE_PORT)/health"

Write-Host ""
Write-Host "================================================================================"
Write-Host "  NORTH POLE OBSERVATORY · DASHBOARD URL DIRECTORY"
Write-Host "================================================================================"
Write-Host "  START HERE -> Master Dashboard (Hub):   http://localhost:$($env:MASTER_PORT)"
Write-Host ""
Write-Host "  Sub-Dashboards:"
Write-Host "    1. Mrs. Claus · 3D Observatory Globe: http://localhost:$($env:GLOBE_PORT)"
Write-Host "    2. Santa & Crew · Command Centre:     http://localhost:$($env:COMMAND_CENTRE_PORT)"
Write-Host "    3. Theo · Peppermint Workshop Gauge:  http://localhost:$($env:WORKSHOP_LEDGER_PORT)/?view=workshop"
Write-Host "    4. Marcus · Enchanted Privacy Ledger: http://localhost:$($env:WORKSHOP_LEDGER_PORT)/?view=ledger"
Write-Host "    5. Dana · Storm Telemetry Console:    http://localhost:$($env:STORM_CONSOLE_PORT)"
Write-Host ""
Write-Host "  Live Zetaris UI (when Docker stack is up):"
Write-Host "    6. Zetaris SQL Workspace:             $($env:ZETARIS_URL)"
Write-Host "================================================================================"
Write-Host "  Stop all: .stop-dashboards.ps1"
Write-Host "================================================================================"
