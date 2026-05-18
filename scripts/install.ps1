$RepoUrl    = "https://github.com/gugugiyu/magic.cpp.git"
$Branch     = "main"
$InstallDir = if ($env:INSTALL_DIR) { $env:INSTALL_DIR } else { "." }
$PidFile    = "$env:TEMP\magiccpp.pid"
$LogFile    = "$env:TEMP\magiccpp.log"

function Write-Step([string]$Title) {
  Write-Host "`n--- $Title ---" -ForegroundColor Cyan
}

function Write-Substep([string]$Message) {
  Write-Host "  -> $Message " -NoNewline -ForegroundColor Yellow
}

function Write-Success([string]$Message) {
  Write-Host "  OK $Message" -ForegroundColor Green
}

function Write-Error([string]$Message) {
  Write-Host "  FAIL $Message" -ForegroundColor Red
}

function Write-Banner {
  Clear-Host
  Write-Host ""
  Write-Host "  +----------------------------------------------+" -ForegroundColor Cyan
  Write-Host "  |        magic.cpp installer                   |" -ForegroundColor Cyan
  Write-Host "  +----------------------------------------------+" -ForegroundColor Cyan
  Write-Host ""
}

function Resolve-RepoDir {
  if (Test-Path "packages/frontend/package.json") {
    return (Get-Location).Path
  }

  $candidate = Join-Path $InstallDir "magic.cpp"
  if (Test-Path (Join-Path $candidate "packages/frontend/package.json")) {
    return $candidate
  }

  return $null
}

# ───── 0. Pre-flight ─────
Write-Banner

Write-Step "1/5  Checking prerequisites"

$bunCmd = Get-Command "bun" -ErrorAction SilentlyContinue
if (-not $bunCmd) {
  Write-Error "Bun is not installed!"
  Write-Host "  Install it: irm bun.sh/install.ps1 | iex" -ForegroundColor Cyan
  exit 1
}
Write-Success "Bun $(& $bunCmd --version)"

$gitCmd = Get-Command "git" -ErrorAction SilentlyContinue
if (-not $gitCmd) {
  Write-Error "Git is not installed! Install from https://git-scm.com"
  exit 1
}
Write-Success "Git $(& $gitCmd --version | Select-Object -First 1)"

# ───── 1. Clone / Update ─────
Write-Step "2/5  Getting the source"

$RepoDir = Resolve-RepoDir

if ($RepoDir) {
  Write-Host "  Located repository at $RepoDir" -ForegroundColor Cyan
  Set-Location $RepoDir

  Write-Substep "Pulling latest changes"
  & $gitCmd checkout $Branch -q
  & $gitCmd pull origin $Branch --ff-only
  Write-Success "Up to date"
} else {
  $RepoDir = Join-Path $InstallDir "magic.cpp"

  if (Test-Path $RepoDir) {
    Write-Host "  Repository exists at $RepoDir -- pulling latest changes" -ForegroundColor Cyan
    Set-Location $RepoDir
    & $gitCmd checkout $Branch -q
    & $gitCmd pull origin $Branch --ff-only
    Write-Success "Up to date"
  } else {
    Write-Host "  Cloning $Branch branch into $RepoDir" -ForegroundColor Cyan
    & $gitCmd clone --branch $Branch $RepoUrl $RepoDir
    Set-Location $RepoDir
    Write-Success "Cloned"
  }
}

# ───── 2. Configure ─────
Write-Step "3/5  Configuration"

if (-not (Test-Path "config/config.toml")) {
  Copy-Item "config/config.example.toml" "config/config.toml"
  Write-Success "Created  config/config.toml from example"
} else {
  Write-Host "  (config/config.toml  already exists -- skipped)" -ForegroundColor DarkGray
}

if (-not (Test-Path "config/.env")) {
  Copy-Item "config/.env.example" "config/.env"
  Write-Success "Created  config/.env from example"
} else {
  Write-Host "  (config/.env         already exists -- skipped)" -ForegroundColor DarkGray
}

# ───── 3. Install & Build ─────
Write-Step "4/5  Installing & building"

Write-Substep "Installing dependencies"
& $bunCmd install
Write-Success "Dependencies installed"

if (Test-Path "packages/public") {
  Write-Host "  (existing build detected -- performing update rebuild)" -ForegroundColor DarkGray
}

Write-Substep "Building frontend"
& $bunCmd run --filter webui build
Write-Success "Frontend built"

Write-Substep "Building backend"
& $bunCmd run --filter server build
Write-Success "Backend built"

# ───── 4. Run ─────
Write-Step "5/5  Starting server"

$OldPid = $null
if (Test-Path $PidFile) {
  $OldPid = Get-Content $PidFile
}

if ($OldPid) {
  $oldProc = Get-Process -Id $OldPid -ErrorAction SilentlyContinue
  if ($oldProc) {
    Write-Substep "Stopping existing server (PID: $OldPid)"
    Stop-Process -Id $OldPid -Force
    Start-Sleep -Seconds 2
    Write-Success "Stopped"
  }
}
Remove-Item $PidFile -ErrorAction SilentlyContinue

$startInfo = New-Object System.Diagnostics.ProcessStartInfo
$startInfo.FileName = "bun"
$startInfo.Arguments = "run", "./packages/backend/dist/index.js"
$startInfo.UseShellExecute = $false
$startInfo.WorkingDirectory = (Get-Location).Path

try {
  $process = [System.Diagnostics.Process]::Start($startInfo)
  $ServerPid = $process.Id
  Set-Content -Path $PidFile -Value $ServerPid

  Start-Sleep -Seconds 2

  $checkProc = Get-Process -Id $ServerPid -ErrorAction SilentlyContinue
  if ($checkProc) {
    Write-Host ""
    Write-Host "  +----------------------------------------------+" -ForegroundColor Green
    Write-Host "  |  OK magic.cpp is now running!                |" -ForegroundColor Green
    Write-Host "  +----------------------------------------------+" -ForegroundColor Green
    Write-Host "  |                                              |" -ForegroundColor Green
    Write-Host "  |    http://localhost:3000                     |" -ForegroundColor Cyan
    Write-Host "  |                                              |" -ForegroundColor Green
    Write-Host "  |  PID:  $ServerPid" -ForegroundColor Green
    Write-Host "  |  Logs: Get-Content '$LogFile' -Wait       |" -ForegroundColor Green
    Write-Host "  +----------------------------------------------+" -ForegroundColor Green
    Write-Host ""
    Write-Host "  +- Tip ----------------------------------------------+" -ForegroundColor Yellow
    Write-Host "  |  Edit config/config.toml to configure your setup   |" -ForegroundColor Yellow
    Write-Host "  |  before using the server.                          |" -ForegroundColor Yellow
    Write-Host "  +----------------------------------------------------+" -ForegroundColor Yellow
    Write-Host ""
  } else {
    Write-Error "Server failed to start."
    exit 1
  }
} catch {
  Write-Error "Failed to start server: $_"
  exit 1
}
