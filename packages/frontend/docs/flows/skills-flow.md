```mermaid
sequenceDiagram
    participant User
    participant UI as 🧩 DialogSkillManager
    participant Store as 🎯 skillsStore
    participant SkillSvc as ⚙️ SkillService
    participant Backend as 🖥️ Backend API
    participant FS as 📁 Skills Directory (.md files)

    Note over User,FS: Skills are user-managed markdown files<br/>stored on the server's skill directory.

    %% ═══════════════════════════════════════════════════════════════════════════
    Note over User,FS: 📋 SKILL LOADING
    %% ═══════════════════════════════════════════════════════════════════════════

    User->>UI: Open Skills Manager dialog
    UI->>UI: Check TTL cache (30s)
    alt cache stale or empty
        UI->>Store: loadSkills()
        Store->>SkillSvc: listSkills()
        SkillSvc->>Backend: GET /api/skills
        Backend->>FS: Read *.md files from skills/ directory
        FS-->>Backend: File contents + metadata
        Backend-->>SkillSvc: SkillDefinition[]
        SkillSvc-->>Store: SkillDefinition[]
        Store->>Store: Update #skills reactive state
        Store-->>UI: Skills loaded, re-render
    else cache still valid
        UI->>UI: Use cached skills
    end

    %% ═══════════════════════════════════════════════════════════════════════════
    Note over User,FS: ➕ IMPORT SKILL
    %% ═══════════════════════════════════════════════════════════════════════════

    User->>UI: Click "Import" or drag-and-drop .md file
    UI->>UI: Read file content
    UI->>UI: Extract name from frontmatter (name: or title:)
    UI->>UI: Sanitize name (kebab-case, lowercase)
    UI->>Store: createSkill(name, content)
    Store->>SkillSvc: createSkill(name, content)
    SkillSvc->>Backend: POST /api/skills {name, content}
    Backend->>FS: Write content to skills/{name}.md
    alt file already exists
        Backend-->>SkillSvc: 409 Conflict
        SkillSvc-->>Store: Error
        Store-->>UI: Toast: "Skill already exists"
    else success
        Backend-->>SkillSvc: SkillDefinition
        SkillSvc-->>Store: SkillDefinition
        Store->>Store: loadSkills() (refresh list)
        Store-->>UI: Toast: "Skill imported"
    end

    %% ═══════════════════════════════════════════════════════════════════════════
    Note over User,FS: ✏️ EDIT SKILL
    %% ═══════════════════════════════════════════════════════════════════════════

    User->>UI: Click "Edit" on skill card
    UI->>UI: Open inline textarea with current content
    User->>UI: Modify content, click "Save"
    UI->>Store: updateSkill(name, newContent)
    Store->>SkillSvc: updateSkill(name, content)
    SkillSvc->>Backend: PUT /api/skills/{name} {content}
    Backend->>FS: Overwrite skills/{name}.md
    Backend-->>SkillSvc: SkillDefinition
    SkillSvc-->>Store: SkillDefinition
    Store->>Store: loadSkills() (refresh list)
    Store-->>UI: Toast: "Skill updated"

    %% ═══════════════════════════════════════════════════════════════════════════
    Note over User,FS: 🗑️ DELETE SKILL
    %% ═══════════════════════════════════════════════════════════════════════════

    User->>UI: Click "Delete" on skill card
    UI->>UI: Show AlertDialog confirmation
    User->>UI: Confirm delete
    UI->>Store: deleteSkill(name)
    Store->>Store: Remove from #skillStates
    Store->>Store: saveSkillStates() (localStorage)
    Store->>SkillSvc: deleteSkill(name)
    SkillSvc->>Backend: DELETE /api/skills/{name}
    Backend->>FS: Delete skills/{name}.md
    Backend-->>SkillSvc: success
    SkillSvc-->>Store: success
    Store->>Store: loadSkills() (refresh list)
    Store-->>UI: Toast: "Skill deleted"

    %% ═══════════════════════════════════════════════════════════════════════════
    Note over User,FS: 🔘 ENABLE/DISABLE SKILL
    %% ═══════════════════════════════════════════════════════════════════════════

    User->>UI: Toggle enable/disable switch on skill card
    UI->>Store: toggleSkill(name, enabled)
    Store->>Store: Update #skillStates[name] = {enabled}
    Store->>Store: saveSkillStates() → localStorage
    Note over Store: Enabled states persisted to localStorage<br/>under SKILLS_LOCALSTORAGE_KEY
```

---

## Skill Architecture

### Overview

Skills are **user-managed Markdown files** that extend the model's capabilities. Each skill is stored in its own directory as `{name}/SKILL.md` with optional YAML frontmatter metadata. The model can discover and read skills via built-in tools (`list_skill`, `read_skill`), and can also access additional files within a skill's directory using the optional `path` parameter.

### Storage Convention

Skills are stored as directories under the skills folder (default: `data/skills/`):

```
data/skills/
├── my-cool-skill/
│   ├── SKILL.md          # Main skill instructions (required)
│   ├── reference.md      # Additional reference files
│   └── templates/        # Subdirectories (depth-1 only in listings)
│       └── prompt.md
└── another-skill/
    └── SKILL.md
```

When importing a skill via the UI, only `SKILL.md` is created. Models can read additional files using `read_skill(name, path="reference.md")`.

### Skill File Format

```markdown
---
title: My Custom Skill
name: my-cool-skill
context: fork
userInvocable: true
disableModelInvocation: false
---

# Instructions

Here are the detailed instructions for this skill.

The model can reference $ARGUMENTS[0], $ARGUMENTS[1], etc.
for parameterized behavior.
```

### Frontmatter Fields

| Field                    | Type     | Default                         | Description                             |
| ------------------------ | -------- | ------------------------------- | --------------------------------------- |
| `title`                  | string   | _(derived from filename)_       | Human-readable display name             |
| `name`                   | string   | _(derived from title/filename)_ | Unique identifier (kebab-case)          |
| `context`                | `'fork'` | —                               | Reserved for future use                 |
| `userInvocable`          | boolean  | `true`                          | Whether the user can directly invoke    |
| `disableModelInvocation` | boolean  | `false`                         | If true, skill is hidden from the model |

### Skill Types and Constants

**Shared types:** `@shared/types/skills.ts`

```typescript
interface SkillFrontmatter {
	context?: 'fork';
	userInvocable?: boolean;
	disableModelInvocation?: boolean;
}

interface SkillDefinition {
	name: string;
	title: string;
	description: string; // Extracted from first heading or frontmatter
	content: string; // Full markdown content
	frontmatter: SkillFrontmatter;
}
```

**Shared constants:** `@shared/constants/skills.ts`

```typescript
SKILLS_DIRECTORY = 'skills';
SKILL_FILE_EXTENSION = '.md';
SKILL_ARGUMENTS_PATTERN = /\$ARGUMENTS\[(\d+)\]/g;

function sanitizeSkillName(name: string): string;
// Converts to kebab-case, lowercase, strips invalid characters
```

---

## skillsStore

**File:** `src/lib/stores/skills.svelte.ts`

### State

```typescript
class SkillsStore {
	#skills: SkillDefinition[]; // Loaded skills
	#skillStates: Record<string, { enabled: boolean }>; // Enabled states
	#isLoading: boolean;
	#error: string | null;
}
```

### Key Getters

| Getter               | Returns             | Description                           |
| -------------------- | ------------------- | ------------------------------------- |
| `skills`             | `SkillDefinition[]` | All loaded skills                     |
| `enabledSkills`      | `SkillDefinition[]` | Only enabled skills                   |
| `modelVisibleSkills` | `SkillDefinition[]` | Enabled AND `!disableModelInvocation` |

### CRUD Operations

| Method                       | Description                             |
| ---------------------------- | --------------------------------------- |
| `loadSkills()`               | Fetch all skills from backend           |
| `createSkill(name, content)` | Create new skill, refresh list          |
| `updateSkill(name, content)` | Update existing skill, refresh list     |
| `deleteSkill(name)`          | Delete skill, clean state, refresh list |
| `findSkill(name)`            | Find by name (sync, from cache)         |

### Tool Integration

| Method                           | Used By           | Description                                                           |
| -------------------------------- | ----------------- | --------------------------------------------------------------------- |
| `getListSkillEntries()`          | `list_skill` tool | Returns enabled, model-visible skills as `{name, title, description}` |
| `getReadSkillContent(name)`      | _(legacy)_        | Previously used by `read_skill`; now handled by backend               |
| `isSkillAvailableForModel(name)` | Tool filtering    | Checks enabled + visible to model                                     |

### Persistence

**Skill enabled states** are persisted to `localStorage` under `SKILLS_LOCALSTORAGE_KEY`:

```json
{
	"my-cool-skill": { "enabled": true },
	"another-skill": { "enabled": false }
}
```

**Default behavior:** Skills are **enabled by default** if no state is stored.

---

## Skill Vault Manager UI

**File:** `src/lib/components/app/dialogs/DialogSkillManager.svelte`

### Features

| Feature            | Description                                         |
| ------------------ | --------------------------------------------------- |
| **Search**         | Filter by title, name, or description               |
| **Sort**           | Recently Modified, Name (A-Z), Enabled then Name    |
| **Import**         | Upload `.md` files via drag-and-drop or file picker |
| **Create**         | New skill with name + content textarea              |
| **Edit**           | Inline markdown editor for existing skills          |
| **Preview**        | Render with MarkdownContent before saving           |
| **Delete**         | AlertDialog confirmation required                   |
| **Duplicate**      | Clone skill as `{name}-copy`                        |
| **Enable/Disable** | Per-skill toggle                                    |
| **TTL Caching**    | 30-second cache to avoid redundant loads            |
| **Badges**         | Total count, enabled count, max 1 MB per skill      |

### UI States

| State           | Display                                 |
| --------------- | --------------------------------------- |
| Loading         | Skeleton cards with spinner             |
| Error           | Error message + Retry button            |
| Empty           | "No skills yet" + Import CTA            |
| Search no match | "No skills match your search"           |
| Edit mode       | Inline textarea with Save/Cancel        |
| Preview mode    | MarkdownContent render with Back button |

### Import Flow

1. User uploads `.md` file (drag-and-drop or click)
2. File content read via `FileReader`
3. Name auto-extracted from frontmatter (`name:` or `title:` field)
4. Falls back to sanitized filename
5. POST to backend, conflict check
6. Refresh skill list on success

---

## Built-in Tool Integration

### `list_skill`

**Tool definition:**

```typescript
{
  name: 'list_skill',
  description: 'List all available user-enabled skills...',
  parameters: { type: 'object', properties: {} }
}
```

**Execution:**

```typescript
const entries = skillsStore.getListSkillEntries();
return JSON.stringify(entries);
// Returns: [{ name, title, description, disableModelInvocation }]
```

Only returns skills that are:

1. **Enabled** (per localStorage state)
2. **Model-visible** (`!disableModelInvocation`)

### `read_skill`

**Tool definition:**

```typescript
{
  name: 'read_skill',
  description: 'Read the full content of a specific skill by name...',
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Skill name from list_skill results' },
      path: { type: 'string', description: 'Optional relative path within skill directory' }
    },
    required: ['name']
  }
}
```

**Execution:** Backend-executed (via `POST /api/tools/execute`).

| Scenario                   | Behavior                                                             |
| -------------------------- | -------------------------------------------------------------------- |
| `path` omitted             | Reads `{name}/SKILL.md` and returns `{ name, content }`              |
| `path` points to file      | Reads file within skill directory, returns `{ name, path, content }` |
| `path` points to directory | Lists entries at depth 1 only (nested dirs not expanded)             |

**Security:** Path traversal (`..`) is rejected. Paths are resolved within the skill directory boundary.

---

## $ARGUMENTS Pattern

Skills can include parameterized placeholders:

```markdown
$ARGUMENTS[0]  — First argument
$ARGUMENTS[1] — Second argument
```

Detected via `SKILL_ARGUMENTS_PATTERN = /\$ARGUMENTS\[(\d+)\]/g`.

The `skillHasArguments()` utility (`src/lib/services/skill-utils.ts`) checks for this pattern, and the UI displays a `$ARGUMENTS` badge on skills that use it.

---

## Backend API

| Method   | Endpoint            | Purpose                                                         |
| -------- | ------------------- | --------------------------------------------------------------- |
| `GET`    | `/api/skills`       | List all skills (reads `{name}/SKILL.md` from skills directory) |
| `POST`   | `/api/skills`       | Create new skill (writes `{name}/SKILL.md`)                     |
| `PUT`    | `/api/skills/:name` | Update existing skill (overwrites `{name}/SKILL.md`)            |
| `DELETE` | `/api/skills/:name` | Delete skill (removes `{name}/` directory)                      |

**Backend handler:** `packages/backend/src/handlers/skills.ts`

Skills are stored as directories under the `skills/` folder (configured via `database.skillsFolder` in config). Each skill directory contains at minimum a `SKILL.md` file.

The `read_skill` tool is executed on the backend via `POST /api/tools/execute` and supports reading additional files within a skill's directory using the optional `path` parameter.

---

## Files

| File                                                       | Purpose                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------- |
| `src/lib/stores/skills.svelte.ts`                          | Reactive skill store (CRUD, enable/disable, tool integration) |
| `src/lib/services/skill.service.ts`                        | Backend API client for skill operations                       |
| `src/lib/components/app/dialogs/DialogSkillManager.svelte` | Full CRUD management UI                                       |
| `src/lib/components/app/SkillCard.svelte`                  | Individual skill card component                               |
| `@shared/types/skills.ts`                                  | Shared TypeScript types                                       |
| `@shared/constants/skills.ts`                              | Shared constants (pattern, directory, sanitize function)      |
| `@shared/constants/prompts-and-tools.ts`                   | `list_skill` and `read_skill` tool definitions                |
| `packages/backend/src/handlers/skills.ts`                  | Backend HTTP handler for skill CRUD                           |
