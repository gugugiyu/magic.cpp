```mermaid
sequenceDiagram
    participant UI as 🧩 ChatSidebar / ChatSidebarFolderItem
    participant convStore as 🗄️ conversationsStore
    participant chatStore as 🗄️ chatStore
    participant DbSvc as ⚙️ DatabaseService / API
    participant SQLite as 🗃️ Backend SQLite

    Note over convStore: Folder State:<br/>folders: DatabaseFolder[]<br/>folderConversations: Map&lt;string, DatabaseConversation[]&gt;

    %% ═══════════════════════════════════════════════════════════════════════════
    Note over UI,SQLite: 📂 INITIALIZATION
    %% ═══════════════════════════════════════════════════════════════════════════

    Note over convStore: Called in init() after loadConversations()
    convStore->>convStore: loadFolders()
    activate convStore
    convStore->>DbSvc: getAllFolders()
    DbSvc->>SQLite: SELECT * FROM folders ORDER BY updatedAt DESC
    SQLite-->>DbSvc: DatabaseFolder[]
    DbSvc-->>convStore: folders
    convStore->>convStore: folders = $state(data)
    deactivate convStore

    %% ═══════════════════════════════════════════════════════════════════════════
    Note over UI,SQLite: ➕ CREATE FOLDER
    %% ═══════════════════════════════════════════════════════════════════════════

    UI->>convStore: createFolder(name, description?)
    activate convStore
    convStore->>DbSvc: createFolder(name, description)
    DbSvc->>SQLite: POST /api/folders { name, description }
    Note right of SQLite: Generates UUID, inserts row<br/>Sets createdAt/updatedAt = Date.now()
    SQLite-->>DbSvc: DatabaseFolder { id, name, description, createdAt, updatedAt }
    DbSvc-->>convStore: folder
    convStore->>convStore: folders.unshift(folder)
    convStore->>convStore: toast.success("Folder created")
    deactivate convStore

    %% ═══════════════════════════════════════════════════════════════════════════
    Note over UI,SQLite: ✏️ RENAME FOLDER (inline edit)
    %% ═══════════════════════════════════════════════════════════════════════════

    UI->>convStore: updateFolder(id, { name: newName })
    activate convStore
    convStore->>DbSvc: updateFolder(id, { name })
    DbSvc->>SQLite: PUT /api/folders/:id { name }
    Note right of SQLite: Auto-sets updatedAt = Date.now()
    SQLite-->>DbSvc: DatabaseFolder
    convStore->>convStore: Replace folder in folders[] by id
    deactivate convStore

    %% ═══════════════════════════════════════════════════════════════════════════
    Note over UI,SQLite: 🗑️ DELETE FOLDER
    %% ═══════════════════════════════════════════════════════════════════════════

    UI->>convStore: deleteFolder(id)
    activate convStore
    convStore->>DbSvc: deleteFolder(id)
    DbSvc->>SQLite: DELETE /api/folders/:id
    Note right of SQLite: FK ON DELETE SET NULL<br/>conversations.folderId → NULL
    SQLite-->>DbSvc: 204 No Content
    convStore->>convStore: folders = folders.filter(f => f.id !== id)
    convStore->>convStore: folderConversations.delete(id)
    convStore->>convStore: toast.success("Folder deleted")
    deactivate convStore

    %% ═══════════════════════════════════════════════════════════════════════════
    Note over UI,SQLite: ➕ CREATE CONVERSATION IN FOLDER
    %% ═══════════════════════════════════════════════════════════════════════════

    UI->>convStore: createConversation(name, folderId)
    activate convStore
    convStore->>DbSvc: createConversation(name)
    DbSvc->>SQLite: POST /api/conversations { name }
    SQLite-->>DbSvc: conversation { id, name, ... }
    convStore->>DbSvc: updateConversation(id, { folderId })
    DbSvc->>SQLite: PUT /api/conversations/:id { folderId }
    Note right of SQLite: Sets conversations.folderId
    SQLite-->>DbSvc: updated conversation
    convStore->>convStore: Add to conversations[], folderConversations map
    convStore->>convStore: activeConversation = conversation
    convStore->>convStore: activeMessages = []
    deactivate convStore

    %% ═══════════════════════════════════════════════════════════════════════════
    Note over UI,SQLite: ↔️ MOVE CONVERSATION TO/FROM FOLDER
    %% ═══════════════════════════════════════════════════════════════════════════

    UI->>convStore: moveConversationToFolder(convId, folderId | null)
    activate convStore
    convStore->>DbSvc: updateConversation(convId, { folderId })
    DbSvc->>SQLite: PUT /api/conversations/:id { folderId }
    Note right of SQLite: folderId=null → removes from folder
    SQLite-->>DbSvc: updated conversation
    convStore->>convStore: Update conversation in conversations[]
    convStore->>convStore: Update folderConversations map
    alt moving to a folder
        convStore->>convStore: Remove from old folder map if applicable
        convStore->>convStore: Add to new folder's conversation list
    else removing from folder (folderId = null)
        convStore->>convStore: Remove from folderConversations map
    end
    convStore->>convStore: Update activeConversation if it's the moved conv
    convStore->>convStore: toast("Moved to {folderName}" / "Removed from folder")
    deactivate convStore

    %% ═══════════════════════════════════════════════════════════════════════════
    Note over UI,SQLite: 🧠 FOLDER MEMORY INJECTION
    %% ═══════════════════════════════════════════════════════════════════════════

    Note over chatStore: During system prompt building
    chatStore->>convStore: getFolderMemoryForConversation(convId)
    activate convStore
    convStore->>convStore: Check folderMemoryEnabled setting
    convStore->>convStore: Look up conversation.folderId
    convStore->>convStore: Find folder in folders[] by folderId
    alt folder found && folder.summary is non-empty
        convStore-->>chatStore: folder.summary
        chatStore->>chatStore: Append "--- Folder Memory ---\n{summary}" to system prompt
    else
        convStore-->>chatStore: null
    end
    deactivate convStore

    %% ═══════════════════════════════════════════════════════════════════════════
    Note over UI,SQLite: 📋 FOLDER MEMORY UI (FolderMemoryPopup)
    %% ═══════════════════════════════════════════════════════════════════════════

    Note over UI: Viewing folder memory summary<br/>Editing summary manually<br/>Auto-generating summary from conversations
    UI->>convStore: updateFolder(folderId, { summary })
    activate convStore
    convStore->>DbSvc: updateFolder(id, { summary })
    DbSvc->>SQLite: PUT /api/folders/:id { summary }
    convStore->>convStore: Update in folders[] array
    deactivate convStore
```

## Folders Feature

Folders let users organize conversations into named groups. Conversations can be moved between folders freely; deleting a folder does **not** delete its conversations (FK `ON DELETE SET NULL`).

---

## Data Model

### DatabaseFolder

| Field         | Type                    | Description                                 |
| ------------- | ----------------------- | ------------------------------------------- |
| `id`          | `string` (UUID)         | Primary key                                 |
| `name`        | `string`                | Display name                                |
| `description` | `string` (default `""`) | Optional description                        |
| `summary`     | `string` (default `""`) | Folder memory — injected into system prompt |
| `createdAt`   | `number`                | Unix ms timestamp                           |
| `updatedAt`   | `number`                | Unix ms timestamp (auto-updated)            |

### DatabaseConversation (folder fields only)

| Field      | Type             | Description                               |
| ---------- | ---------------- | ----------------------------------------- |
| `folderId` | `string \| null` | FK → `folders.id`. Null = not in a folder |

Indexed on `folderId` for efficient folder-scoped queries.

---

## API Routes

| Method   | URL                              | Handler                  | Description                                              |
| -------- | -------------------------------- | ------------------------ | -------------------------------------------------------- |
| `GET`    | `/api/folders`                   | `getFolders`             | List all folders (ordered by `updatedAt` DESC)           |
| `POST`   | `/api/folders`                   | `createFolder`           | Create folder. Body: `{ name, description? }`            |
| `GET`    | `/api/folders/:id`               | `getFolder`              | Get single folder (404 if missing)                       |
| `PUT`    | `/api/folders/:id`               | `updateFolder`           | Update folder. Body: `{ name?, description?, summary? }` |
| `DELETE` | `/api/folders/:id`               | `deleteFolder`           | Delete folder. Conversations get `folderId = NULL`       |
| `GET`    | `/api/folders/:id/conversations` | `getFolderConversations` | List conversations in folder                             |
| `PUT`    | `/api/conversations/:id`         | `updateConversation`     | Set `folderId` to move conversation to/from folder       |

---

## File Index

| File                                                                                           | Lines                          | Role                                               |
| ---------------------------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------- |
| **Backend**                                                                                    |                                |                                                    |
| `packages/shared/types/index.ts`                                                               | 104–123                        | `DatabaseFolder` & `DatabaseConversation` types    |
| `packages/shared/types/routes.ts`                                                              | 158–177                        | Route tree definitions                             |
| `packages/backend/src/database/schema-drizzle.ts`                                              | 4–13, 22, 29                   | SQLite schema + FK + indexes                       |
| `packages/backend/src/database/queries/folders.ts`                                             | 1–70                           | CRUD query functions                               |
| `packages/backend/src/database/queries/conversations.ts`                                       | 42, 61–63, 116–124             | Folder FK in conversation queries                  |
| `packages/backend/src/handlers/folders.ts`                                                     | 1–171                          | HTTP handlers for folder endpoints                 |
| `packages/backend/src/handlers/conversations.ts`                                               | 156                            | `folderId` handling in conversation update         |
| `packages/backend/src/handlers/tools.ts`                                                       | 454–471                        | LLM-accessible folder tools                        |
| `packages/backend/src/router.ts`                                                               | 143–159                        | Route dispatch                                     |
| **Frontend**                                                                                   |                                |                                                    |
| `packages/frontend/src/lib/api/folders.api.ts`                                                 | 1–63                           | HTTP API wrappers                                  |
| `packages/frontend/src/lib/services/database.service.ts`                                       | 203–236                        | `DatabaseService` folder methods                   |
| `packages/frontend/src/lib/utils/api-routes.ts`                                                | 141–147                        | Route constants                                    |
| `packages/frontend/src/lib/stores/conversations.svelte.ts`                                     | 101–105, 279–317, 933–1070     | Store state + folder methods                       |
| `packages/frontend/src/lib/stores/chat.svelte.ts`                                              | 659–664, 957–969, 1400–1412    | Folder memory injection                            |
| `packages/frontend/src/lib/components/app/chat/ChatSidebar/ChatSidebar.svelte`                 | 37–41, 63–65, 158–189, 289–365 | Sidebar folder list + creation form                |
| `packages/frontend/src/lib/components/app/chat/ChatSidebar/ChatSidebarFolderItem.svelte`       | 1–231                          | Single folder: expand, rename, create conv, delete |
| `packages/frontend/src/lib/components/app/chat/ChatSidebar/ChatSidebarConversationItem.svelte` | 96–98, 241–273                 | Move to/remove from folder context menu            |
| `packages/frontend/src/lib/components/app/chat/ChatSidebar/FolderMemoryPopup.svelte`           | 1–133                          | Folder memory modal                                |
| `packages/frontend/src/lib/components/app/chat/ChatScreen/ChatScreen.svelte`                   | 114–128                        | Placeholder text with folder name                  |
| `packages/frontend/src/lib/enums/builtin-tools.ts`                                             | 24–25, 94–98, 123–124, 143–148 | Built-in folder tool definitions                   |
| `packages/frontend/src/lib/constants/settings/settings-config.ts`                              | 98, 228–229                    | `folderMemoryEnabled` setting                      |

---

## Storage Strategy

Folders are persisted to **backend SQLite** (not IndexedDB like conversations). The frontend fetches them via REST API during `init()`.

| Data                                          | Location              | Persistence                     |
| --------------------------------------------- | --------------------- | ------------------------------- |
| Folder metadata                               | Backend SQLite        | Durable                         |
| Conversation-to-folder mapping                | Backend SQLite        | FK on `conversations.folder_id` |
| Folder memory setting (`folderMemoryEnabled`) | Frontend LocalStorage | Per-session default             |

---

## Component Behaviors

### ChatSidebar

- Only conversations **without** a `folderId` appear in the main "Conversations" list
- A "Folders" group section renders all folders from `conversationsStore.folders`
- Clicking the `FolderPlus` button reveals an inline card-style form with Name and Description inputs

### ChatSidebarFolderItem

- Default state: **expanded** (`isExpanded = true`)
- Creating a new chat in folder auto-expands the folder
- Collapsing a folder cancels any in-progress creation dialog
- Ellipsis dropdown (Rename, New Chat, Delete) appears on hover via `renderActionsDropdown` state
- Inline rename uses an `<Input>` field; Enter saves, Escape cancels, blur saves
- "No conversations yet" placeholder shown when folder is empty

### ChatSidebarConversationItem

- "Move to folder" submenu in the conversation dropdown
- If conversation already has a `folderId`, shows "Remove from folder" as the first option
- Lists all folders as menu items; current folder is disabled
- If no folders exist, shows "No folders" label

### FolderMemoryPopup

- Modal dialog for viewing/editing/auto-generating folder memory
- Auto-generate sends last 20 messages from folder conversations to the model with a summarization prompt
- Memory is saved as `folder.summary` via `updateFolder()`

### ChatScreen

- Chat placeholder prepends folder name: `"{FolderName} - Type a message"`
- New conversations in a folder show the centered welcome screen (same as normal new chat)

---

## Folder Memory Injection

Folder memory is automatically injected into the system prompt in three scenarios:

1. **New conversation** — when building the initial system message
2. **Dispatch messages** — before sending a user message to the API
3. **Continue generation** — when continuing an existing generation

The injection pattern:

```
--- Folder Memory ---
{summary}
```

Controlled by the `folderMemoryEnabled` setting (default: `true`). Only injected when the conversation has a non-empty `folderId` and the folder has a non-empty `summary`.

---

## LLM Built-in Tools

Two backend-executed tools are available via `/api/tools/execute`:

- `list_folders` — returns all folders as JSON
- `get_folders` — takes `{ id }`, returns `{ folder, conversations[] }`

These are enabled/disabled via the `BUILTIN_TOOL_FOLDER_TOOLS` settings group.
