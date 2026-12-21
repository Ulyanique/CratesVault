$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw 'Node.js 22.12 or newer is required. Install the current LTS from https://nodejs.org/ and rerun start.ps1.' }
$nodeVersion = [version]((node -p "process.versions.node") -replace '-.*$','')
if ($nodeVersion -lt [version]'22.12.0') { throw "Node.js 22.12 or newer is required. Found $nodeVersion." }
Write-Host 'Installing/checking CrateVault dependencies…' -ForegroundColor Cyan
npm install
if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
Write-Host 'Starting CrateVault desktop development app…' -ForegroundColor Green
npm run desktop:dev
if ($LASTEXITCODE -ne 0) { throw 'CrateVault exited with an error.' }
