param(
  [switch]$NoRestart,
  [switch]$NoTests,
  [switch]$Log,
  [string]$Seed = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$pidFile = Join-Path $root ".server.pid"

Write-Host ""
Write-Host "=== BoBoZan dev ===" -ForegroundColor Cyan
Write-Host "root: $root"

# 1) syntax check
Write-Host "[1/4] syntax check..." -ForegroundColor Yellow
$files = @()
$files += Get-ChildItem -Path (Join-Path $root "js\*.js") -File
$files += Get-ChildItem -Path (Join-Path $root "js\ai\*.js") -File
$files += Get-ChildItem -Path (Join-Path $root "js\server\*.js") -File
$files += Get-ChildItem -Path (Join-Path $root "js\data\*.js") -File
$files += Get-ChildItem -Path (Join-Path $root "test\*.js") -File
foreach ($file in $files) {
  node --check $file.FullName
  if ($LASTEXITCODE -ne 0) {
    throw "syntax error: $($file.Name)"
  }
}
Write-Host "  OK ($($files.Count) files)"

# 2) tests
if (-not $NoTests) {
  Write-Host "[2/4] tests..." -ForegroundColor Yellow
  node --test `
    test/engine.test.js `
    test/ai.test.js `
    test/advanced.test.js `
    test/multiplayer.test.js `
    test/mcts.test.js `
    test/personality.test.js `
    test/personality-advanced.test.js `
    test/rooms.test.js `
    test/rule-update.test.js `
    test/weighted.test.js `
    test/table.test.js `
    test/game-files.test.js `
    test/ui-dom.test.js
  if ($LASTEXITCODE -ne 0) {
    throw "tests failed"
  }
  Write-Host "  OK"
}
if ($NoTests) {
  Write-Host "[2/4] skipped tests (-NoTests)"
}

# 3) restart server
if (-not $NoRestart) {
  Write-Host "[3/4] restart server..." -ForegroundColor Yellow

  $hadPidFile = Test-Path $pidFile
  if ($hadPidFile) {
    $oldPid = (Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($oldPid) {
      Get-Process -Id ([int]$oldPid) -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
  }
  if (-not $hadPidFile) {
    try {
      $conn = Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction Stop | Select-Object -First 1
      if ($conn) {
        Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
      }
    } catch {
      # no listener; continue
    }
  }

  Start-Sleep -Milliseconds 400
  $serverArgs = @("server.js")
  if ($Log) { $serverArgs += "--log" }
  if ($Seed -ne "") { $serverArgs += ("--seed=" + $Seed) }

  $proc = Start-Process -FilePath "node" -ArgumentList $serverArgs -WorkingDirectory $root -WindowStyle Hidden -PassThru
  Set-Content -LiteralPath $pidFile -Value $proc.Id -Encoding ASCII
  Start-Sleep -Seconds 1
  Write-Host "  PID=$($proc.Id)"
}
if ($NoRestart) {
  Write-Host "[3/4] skipped restart (-NoRestart)"
}

# 4) health check
Write-Host "[4/4] health check..." -ForegroundColor Yellow
try {
  $resp = Invoke-WebRequest -UseBasicParsing "http://localhost:5173/api/health" -TimeoutSec 3
  Write-Host "  HTTP $($resp.StatusCode)"
} catch {
  Write-Host "  health check failed: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}

Write-Host ""
Write-Host "done: http://localhost:5173/online.html" -ForegroundColor Green
