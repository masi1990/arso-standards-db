# Verifies Next.js on localhost responds with text/css for built CSS files (IIS MIME troubleshooting).
# Usage: .\scripts\verify-iis-next.ps1 [-Port 8010] [-FrontendRelativePath frontend]

param(
  [int] $Port = 8010,
  [string] $FrontendRelativePath = "frontend"
)

$ErrorActionPreference = "Stop"
# scripts/verify-iis-next.ps1 -> repo root
$root = Split-Path -Parent $PSScriptRoot

$cssDir = Join-Path $root "$FrontendRelativePath\.next\static\css"
$base = "http://127.0.0.1:$Port"

Write-Host "Root: $root"
Write-Host "Probing: $base"

try {
  $head = Invoke-WebRequest -Uri $base -Method Head -UseBasicParsing -TimeoutSec 10
  Write-Host "GET $base -> $($head.StatusCode)"
} catch {
  Write-Host "FAIL: Next does not respond on $base — start PM2 app arso-standards-web (port $Port)." -ForegroundColor Red
  exit 1
}

if (-not (Test-Path $cssDir)) {
  Write-Host "WARN: No folder $cssDir — run npm run build -w @arso/frontend first." -ForegroundColor Yellow
  exit 0
}

$cssFiles = Get-ChildItem -Path $cssDir -Filter "*.css" -File | Select-Object -First 3
if ($cssFiles.Count -eq 0) {
  Write-Host "WARN: No *.css under $cssDir" -ForegroundColor Yellow
  exit 0
}

foreach ($f in $cssFiles) {
  $rel = "_next/static/css/$($f.Name)"
  $url = "$base/$rel"
  try {
    $r = Invoke-WebRequest -Uri $url -Method Head -UseBasicParsing -TimeoutSec 10
    $ct = $r.Headers["Content-Type"]
    if ($ct -match "text/css") {
      Write-Host "OK   $rel -> $ct" -ForegroundColor Green
    } else {
      Write-Host "BAD  $rel -> Content-Type: $ct (expected text/css)" -ForegroundColor Red
    }
  } catch {
    Write-Host "FAIL $url $($_.Exception.Message)" -ForegroundColor Red
  }
}

Write-Host "Done."
