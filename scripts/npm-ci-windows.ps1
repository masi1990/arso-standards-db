<# 
  Stops Node.js processes launched from the system install (Program Files\nodejs),
  waits briefly, then runs npm ci from the repo root. Use this when npm ci fails with
  EPERM unlink on node_modules\.prisma\client\query_engine-windows.dll.node (DLL in use).
  Does not stop Cursor or other apps that bundle their own Node.
#>
$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $RepoRoot

$stopped = @()
Get-Process -Name node -ErrorAction SilentlyContinue | ForEach-Object {
  $path = $_.Path
  if ($path -match '(?i)Program Files\\nodejs\\') {
    Write-Host "Stopping system node PID $($_.Id): $path"
    Stop-Process -Id $_.Id -Force
    $stopped += $_.Id
  }
}
if ($stopped.Count -gt 0) {
  Start-Sleep -Seconds 2
}

npm ci @args
exit $LASTEXITCODE
