<p align="center">
  <img src="./resources/images/welcome-preview.png" width="600" alt="Preview">
</p>

# magic.cpp (working name)

A lightweight, minimal web UI built on top of **llama.cpp** — but with a few extra features that make it more practical to use day-to-day.

This started as a personal tweak… and slowly turned into a full fork.

---

## Why this exists

I really like how clean and minimal the original llama.cpp web UI is. But it feels a bit behind compared to other tools out there.

So instead of switching away, I forked it and added the stuff I personally missed — while trying *very hard* not to bloat it.

**Goals:**
- Keep the frontend simple (no heavy frameworks or extra deps, mirror mainstream useful PR every now and then)
- Add useful features without turning it into a monster
- Stay usable both online (API providers) and offline- (local models)

---

## Features

### Skills system
<p align="center">
  <img src="./resources/images/skills-preview.png" width="600">
</p>

- Claude-like "skills"
- Auto-detects global skill folders from providers like Codex, Claude, Gemini, Qwen

---

### ⚙️ Presets
<p align="center">
  <img src="./resources/images/presets-preview.png" width="600">
</p>

- Same underlying model but with different setups
- Bundle together:
  - System prompts
  - Tools
  - Common prompts

### Themes
<p align="center">
  <img src="./resources/images/everforest-preview.png" width="500">
  <img src="./resources/images/tokyonight-preview.png" width="500">
</p>

- Currently supporting Everforest and Tokyo Night  
- Easy to add more (they’re cheap!)

### Built-in tools
<p align="center">
  <img src="./resources/images/builtin-tools-preview.png" width="600">
</p>

Includes:
- Time & location
- Sub-agents
- Calculator
- Todo list

(Some overlap with upstream llama.cpp, but extended a bit here.)

### Backend (optional)
<p align="center">
  <img src="./resources/images/connection-preview.png" width="600">
</p>

- Centralized backend for managing providers
- Model pool support
- Still keeps agent loop in frontend (to avoid breaking stuff)

### 📁 File system (WIP)
<p align="center">
  <img src="./resources/images/fs-preview.png" width="600">
</p>

- Sandbox + permissions
- Similar idea to coding agents
- Still early, not heavily developed yet

### Filters
<p align="center">
  <img src="./resources/images/filters-preview.png" width="600">
</p>

- Simple visual filters
- Example: remove emojis from responses

### Quick start

**One-line install (Linux / macOS)**
```bash
curl -fsSL https://raw.githubusercontent.com/gugugiyu/magic.cpp/main/scripts/install.sh | bash
```

**One-line install (Windows PowerShell)**
```powershell
irm https://raw.githubusercontent.com/gugugiyu/magic.cpp/main/scripts/install.ps1 | iex
```

The script clones the repo into `./magic.cpp`, installs dependencies, builds, and starts the server at `http://localhost:3000`.

> **⚠️ Fresh install only.** For updates, see [Updating](#updating) below.

### Updating

```bash
cd magic.cpp && bash scripts/install.sh
```

Or on Windows:

```powershell
cd magic.cpp
powershell -File scripts/install.ps1
```

This pulls the latest changes, reinstalls dependencies, rebuilds, and restarts the server.

### Prerequisites

- **Bun** 1.2+ ([install guide](https://bun.sh))
- **Git**

### Manual setup

#### 1. Clone the repo

```bash
git clone https://github.com/gugugiyu/magic.cpp
cd magic.cpp
```

#### 2. Configure

```bash
cp config/config.example.toml config/config.toml
```

Edit with any text editor. Optional environment variables:

```bash
cp config/.env.example config/.env
```

#### 3. Install dependencies

```bash
bun install
```

#### 4. Build

```bash
bun run --filter webui build
bun run --filter server build
```

#### 5. Run

```bash
bun run ./packages/backend/dist/index.js
```

The server will be available at `http://localhost:3000`.

## Run with Docker

> Note: Skill auto-detection may not work properly in Docker due to environment differences.

```bash
docker build -t webui:latest .
docker run \
  -p 3000:3000 \
  -v /path/to/your/data-dir:/app/data \
  -v ./config:/app/config \
  --name webui \
  -d \
  --add-host=host.docker.internal:host-gateway \
  webui:latest
```

This runs the container in [detached mode](https://www.freecodecamp.org/news/docker-detached-mode-explained/), you can easily toggle it on and off with:
```bash
# Stop it now
docker stop webui
# Start it back again
docker start webui
# Or to delete it
docker stop webui
```

## Contributing

Not quite ready for contributions yet — still refactoring things.

## AI disclosure
Some parts of this project were built with help from AI (mostly tricky parts of the agent loop from llama.cpp).

Everything else, including features, design decisions, and overall structure was implemented by me.

## Final note
This is a hobby project. Things might break. Things will definitely change. However, if you like minimal tools with just enough extra power, you might enjoy it