# AURA Twin one-click launcher (Windows PowerShell).
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$Py = Join-Path $Root "backend\.venv\Scripts\python.exe"
if (-not (Test-Path $Py)) {
    Write-Host "Creating backend virtual environment..."
    py -3.11 -m venv (Join-Path $Root "backend\.venv")
    & $Py -m pip install --quiet -r (Join-Path $Root "backend\requirements.txt")
}

if (-not (Test-Path (Join-Path $Root "frontend\node_modules"))) {
    Write-Host "Installing frontend dependencies..."
    Push-Location (Join-Path $Root "frontend")
    npm install
    Pop-Location
}

$Api = Start-Process -FilePath $Py `
    -ArgumentList "-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", "8000" `
    -WorkingDirectory $Root -PassThru -WindowStyle Hidden
$Web = Start-Process -FilePath "npm.cmd" `
    -ArgumentList "run", "dev", "--", "--host", "127.0.0.1", "--strictPort" `
    -WorkingDirectory (Join-Path $Root "frontend") -PassThru -WindowStyle Hidden

try {
    $Ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        try {
            $null = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:8000/api/v1/health" -TimeoutSec 2
            $null = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:5173/" -TimeoutSec 2
            $Ready = $true
            break
        } catch {
            Start-Sleep -Milliseconds 500
        }
    }
    if ($Ready) {
        Write-Host "AURA Twin is running: http://localhost:5173"
        Write-Host "API docs: http://localhost:8000/docs"
        Write-Host "Press Ctrl+C to stop both servers."
    } else {
        Write-Host "Servers did not become healthy in time; check the terminal output."
    }
    Wait-Process -Id $Api.Id, $Web.Id
} finally {
    foreach ($Proc in @($Api, $Web)) {
        if ($Proc -and -not $Proc.HasExited) {
            # Kill the whole process tree so the Vite/uvicorn children do not linger on the ports.
            & taskkill /PID $Proc.Id /T /F 2>$null | Out-Null
        }
    }
}
