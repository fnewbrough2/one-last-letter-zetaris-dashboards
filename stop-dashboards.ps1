#Requires -Version 5.1
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$PidDir = Join-Path $Root ".pids"

if (-not (Test-Path $PidDir)) {
    Write-Host "No running dashboards found (.pids/ does not exist)."
    exit 0
}

Get-ChildItem -Path $PidDir -Filter "*.pid" | ForEach-Object {
    $name = $_.BaseName
    $pidVal = (Get-Content $_.FullName).Trim()
    if ($pidVal -and (Get-Process -Id $pidVal -ErrorAction SilentlyContinue)) {
        Stop-Process -Id $pidVal -Force -ErrorAction SilentlyContinue
        Write-Host "  [stop] $name (PID $pidVal)"
    } else {
        Write-Host "  [clean] $name (stale PID $pidVal)"
    }
    Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue
}

Write-Host "All North Pole Observatory dashboards stopped."
