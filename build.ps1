$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw 'Node.js 22.12 or newer is required. Install Node.js and rerun build.ps1.' }
$nodeVersion = [version]((node -p "process.versions.node") -replace '-.*$','')
if ($nodeVersion -lt [version]'22.12.0') { throw "Node.js 22.12 or newer is required. Found $nodeVersion." }

Write-Host 'Installing dependencies…' -ForegroundColor Cyan
npm install
if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
Write-Host 'Building the Windows x64 installer…' -ForegroundColor Cyan
npm run desktop:build
if ($LASTEXITCODE -ne 0) { throw 'Windows packaging failed.' }
Write-Host "Build finished. Look in $root\release for the CrateVault installer (.exe)." -ForegroundColor Green
