# Starts the Next.js dashboard on http://localhost:3001
#   .\start-frontend.ps1        optimized production build (use this for demos and the public tunnel link)
#   .\start-frontend.ps1 -Dev   development server with live reload (use this while editing code)
param([switch]$Dev)
$ErrorActionPreference = "Stop"
Set-Location "$PSScriptRoot\frontend"
if (-not (Test-Path "node_modules")) { npm install }
if ($Dev) {
    npm run dev
} else {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Build failed - see the errors above." }
    npm run start
}
