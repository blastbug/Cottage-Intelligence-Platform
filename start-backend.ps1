# Starts the FastAPI backend on http://localhost:8000 (creates the virtualenv on first run).
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Test-Path ".venv\Scripts\python.exe")) {
    Write-Host "Creating virtual environment with Python 3.13..."
    py -3.13 -m venv .venv
    if ($LASTEXITCODE -ne 0) { throw "Python 3.13 not found. Install it from python.org or: winget install Python.Python.3.13" }
    .\.venv\Scripts\python.exe -m pip install --upgrade pip
    .\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
}
if (-not (Test-Path ".env")) { Copy-Item ".env.example" ".env"; Write-Host "Created .env - add your ANTHROPIC_API_KEY to it." }

Set-Location backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
