param(
    [switch]$WithDemoUsers = $true
)

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"

Write-Host "==> [1/3] Aplicando migracoes Alembic e seed inicial..." -ForegroundColor Cyan
Push-Location $BackendDir
try {
    uv run alembic upgrade head
    if ($WithDemoUsers) {
        uv run python -m app.seed --with-demo-users
    } else {
        uv run python -m app.seed
    }
} finally {
    Pop-Location
}

Write-Host "==> [2/3] Iniciando Backend FastAPI em http://127.0.0.1:8000 ..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$BackendDir'; uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000"

Write-Host "==> [3/3] Iniciando Frontend Vite em http://localhost:5173 ..." -ForegroundColor Green
Set-Location $FrontendDir
npm run dev
