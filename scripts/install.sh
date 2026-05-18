#!/usr/bin/env bash
set -euo pipefail

REPO_URL="https://github.com/gugugiyu/magic.cpp.git"
BRANCH="main"
INSTALL_DIR="${INSTALL_DIR:-.}"
PID_FILE="/tmp/magiccpp.pid"
LOG_FILE="/tmp/magiccpp.log"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
DIM='\033[2m'
NC='\033[0m'

print_step() {
  printf "\n${CYAN}━━━ ${BOLD}%s${NC}\n" "$1"
}

print_substep() {
  printf "  ${YELLOW}→${NC} ${BOLD}%s${NC} " "$1"
}

print_success() {
  printf "${GREEN}✔${NC} %s\n" "$1"
}

print_error() {
  printf "${RED}✘${NC} %s\n" "$1"
}

print_banner() {
  clear 2>/dev/null || true
  printf "\n"
  printf "${CYAN}  ╔══════════════════════════════════════════╗${NC}\n"
  printf "${CYAN}  ║        ${BOLD}magic.cpp installer${NC}${CYAN}            ║${NC}\n"
  printf "${CYAN}  ╚══════════════════════════════════════════╝${NC}\n"
  printf "\n"
}

cleanup() {
  rm -f /tmp/magiccpp_install.$$
}
trap cleanup EXIT

# ──────────────────────────────────────────────
# Determine repo location
# ──────────────────────────────────────────────
resolve_repo_dir() {
  if [ -f "packages/frontend/package.json" ]; then
    echo "$PWD"
  elif [ -d "$INSTALL_DIR/magic.cpp" ] && [ -f "$INSTALL_DIR/magic.cpp/packages/frontend/package.json" ]; then
    cd "$INSTALL_DIR/magic.cpp"
    echo "$PWD"
  else
    echo ""
  fi
}

# ──────────────────────────────────────────────
# Pre-flight
# ──────────────────────────────────────────────
print_banner

print_step "1/5  Checking prerequisites"

if ! command -v bun &>/dev/null; then
  print_error "Bun is not installed!"
  echo -e "  Install it: ${CYAN}curl -fsSL https://bun.sh/install | bash${NC}"
  exit 1
fi
print_success "Bun  $(bun --version)"

if ! command -v git &>/dev/null; then
  print_error "Git is not installed!"
  echo -e "  Install git first (${DIM}apt install git, brew install git, etc.${NC})"
  exit 1
fi
print_success "Git  $(git --version 2>&1 | head -1)"

# ──────────────────────────────────────────────
# Clone / Update
# ──────────────────────────────────────────────
print_step "2/5  Getting the source"

REPO_DIR="$(resolve_repo_dir)"

if [ -n "$REPO_DIR" ]; then
  echo -e "  Located repository at ${CYAN}$REPO_DIR${NC}"
  cd "$REPO_DIR"

  echo -e "  ${YELLOW}→${NC} ${BOLD}Pulling latest changes${NC}"
  git checkout "$BRANCH" -q
  git pull origin "$BRANCH" --ff-only
else
  REPO_DIR="$INSTALL_DIR/magic.cpp"

  if [ -d "$REPO_DIR" ]; then
    echo -e "  Repository exists at ${CYAN}$REPO_DIR${NC} — pulling latest changes"
    cd "$REPO_DIR"
    echo -e "  ${YELLOW}→${NC} ${BOLD}Pulling latest changes${NC}"
    git checkout "$BRANCH" -q
    git pull origin "$BRANCH" --ff-only
  else
    echo -e "  Cloning ${CYAN}$BRANCH${NC} branch into ${CYAN}$REPO_DIR${NC}"
    git clone --branch "$BRANCH" "$REPO_URL" "$REPO_DIR" --quiet
    cd "$REPO_DIR"
    print_success "Cloned"
  fi
fi

# ──────────────────────────────────────────────
# Configure
# ──────────────────────────────────────────────
print_step "3/5  Configuration"

if [ ! -f "config/config.toml" ]; then
  cp config/config.example.toml config/config.toml
  print_success "Created  config/config.toml from example"
else
  echo -e "  ${DIM}config/config.toml  already exists — skipped${NC}"
fi

if [ ! -f "config/.env" ]; then
  cp config/.env.example config/.env
  print_success "Created  config/.env from example"
else
  echo -e "  ${DIM}config/.env         already exists — skipped${NC}"
fi

# ──────────────────────────────────────────────
# Install & Build
# ──────────────────────────────────────────────
print_step "4/5  Installing & building"

print_substep "Installing dependencies"
bun install 2>&1
print_success "Dependencies installed"

IS_UPDATE=false
if [ -d "packages/public" ]; then
  IS_UPDATE=true
  echo -e "  ${DIM}(existing build detected — performing update rebuild)${NC}"
fi

echo -e "  ${YELLOW}→${NC} ${BOLD}Building frontend${NC}"
bun run --filter webui build 2>&1
print_success "Frontend built"

echo -e "  ${YELLOW}→${NC} ${BOLD}Building backend${NC}"
bun run --filter server build 2>&1
print_success "Backend built"

# ──────────────────────────────────────────────
# Run
# ──────────────────────────────────────────────
print_step "5/5  Starting server"

OLD_PID=""
if [ -f "$PID_FILE" ]; then
  OLD_PID=$(cat "$PID_FILE")
fi

if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
  print_substep "Stopping existing server (PID: $OLD_PID)"
  kill "$OLD_PID" 2>/dev/null
  for i in 1 2 3 4 5; do
    kill -0 "$OLD_PID" 2>/dev/null || break
    sleep 1
  done
  print_success "Stopped"
fi
rm -f "$PID_FILE"

nohup bun run ./packages/backend/dist/index.js > "$LOG_FILE" 2>&1 &
SERVER_PID=$!
echo "$SERVER_PID" > "$PID_FILE"

sleep 2

if kill -0 "$SERVER_PID" 2>/dev/null; then
  printf "\n"
  printf "${GREEN}  ┌──────────────────────────────────────────────────┐${NC}\n"
  printf "${GREEN}  │  ${BOLD}✔ magic.cpp is now running!${NC}${GREEN}                  │${NC}\n"
  printf "${GREEN}  ├──────────────────────────────────────────────────┤${NC}\n"
  printf "${GREEN}  │                                                  │${NC}\n"
  printf "${GREEN}  │  ${CYAN}${BOLD}  http://localhost:3000${NC}${GREEN}                      │${NC}\n"
  printf "${GREEN}  │                                                  │${NC}\n"
  printf "${GREEN}  │  PID:  ${SERVER_PID}${NC}\n"
  printf "${GREEN}  │  Logs: ${DIM}tail -f $LOG_FILE${NC}${GREEN}               │${NC}\n"
  printf "${GREEN}  └──────────────────────────────────────────────────┘${NC}\n"
  printf "\n"
  printf "${YELLOW}  ┌─ Tip ───────────────────────────────────────────┐${NC}\n"
  printf "${YELLOW}  │  Edit ${BOLD}config/config.toml${NC}${YELLOW} to configure your setup   │${NC}\n"
  printf "${YELLOW}  │  before using the server.                        │${NC}\n"
  printf "${YELLOW}  └─────────────────────────────────────────────────┘${NC}\n"
  printf "\n"
else
  print_error "Server failed to start. Check logs:"
  echo -e "  ${CYAN}cat $LOG_FILE${NC}"
  exit 1
fi
