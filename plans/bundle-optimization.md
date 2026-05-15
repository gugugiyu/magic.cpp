# Plan: Bundle Size Optimization & Chunked Mode

> **Status:** Draft  
> **Scope:** Frontend (SvelteKit + Vite) + Backend (Bun static serving)  
> **Last Updated:** 2026-05-15

---

## 1. Executive Summary

The frontend currently produces a single ~8 MB JS file + ~1 MB CSS (total ~9.1 MB) due to `bundleStrategy: 'single'` in `svelte.config.js`. This was chosen intentionally to simplify embedding into the llama-server binary, but it prevents code-splitting and defeats tree-shaking for several large dependencies.

Investigation found:

| Layer | Current Size | Issue |
|---|---|---|
| Frontend JS bundle | ~8 MB | `bundleStrategy: 'single'` disables code-splitting; default imports prevent tree-shaking of highlight.js, katex, pdfjs-dist |
| Frontend CSS bundle | ~1 MB | Includes katex.min.css, highlight.js themes, TailwindCSS |
| Backend dist | 479 KB | Reasonable — no action needed |
| Total output | ~9.1 MB | |

This plan addresses the frontend bloat through two complementary strategies:

1. **Tree-shaking & import hygiene** — fix default imports and language registrations that defeat Rollup's DCE
2. **Chunked output support** — switch from `bundleStrategy: 'single'` to code-split, adapt the build pipeline, and verify the backend static handler works correctly

---

## 2. Current State Analysis

### 2.1 Configuration

| File | Setting | Effect |
|---|---|---|
| `svelte.config.js:24-26` | `bundleStrategy: 'single'` | Forces SvelteKit to emit one JS + one CSS file |
| `vite.config.ts:104` | `assetsInlineLimit: 32000` (32 KB) | Assets >32 KB become separate files (fonts, etc.) |
| `vite.config.ts:103` | `chunkSizeWarningLimit: 3072` | Warns at 3 MB, not 1 MB default — signals awareness of large bundle |
| `vite.config.ts:29` | `ENABLE_JS_MINIFICATION: true` | Enables esbuild minification |
| `svelte.config.js:16` | `router: { type: 'hash' }` | Hash routing — SPA fallback not strictly needed for navigation |

### 2.2 Dependency Import Analysis

| Dependency | node_modules size | Import form | In main bundle? | Tree-shakable? | Est. bundle contribution |
|---|---|---|---|---|---|
| **highlight.js** | 9.3 MB | `import hljs from 'highlight.js'` (default) | Yes — static | **No** — default import defeats DCE | ~2-3 MB |
| **lowlight** (with `all`) | 120 KB | `import { all } from 'lowlight'` | Yes — static | Partial — `all` registers 190 languages vs `common` (30) | ~500 KB |
| **pdfjs-dist** | 15 MB (build/) | `import * as pdfjs` (namespace) | Yes — static | Moderate — Rollup can DCE unused named exports | ~400-800 KB |
| **@modelcontextprotocol/sdk** | 6 MB | Named imports from subpaths | Yes — static | **Good** — subpath imports are fully tree-shakable | ~300 KB |
| **katex** | 3 MB (dist/) | Via `rehype-katex` → `import katex from 'katex'` (default) | Yes — static | **No** — default import | ~500 KB |
| **remark/rehype/unified** | ~2 MB | Named imports from subpaths | Yes — static | Good | ~400 KB |
| **bits-ui** | 5.4 MB | Named imports per component | Yes — static | Good — per-component imports DCE unused | ~200 KB |
| **svelte** runtime | 3.9 MB | Framework internals | Yes — static | N/A — whole runtime needed | ~500 KB |
| **mermaid** | 3.1 MB (min) | `await import('mermaid')` | **No — dynamic** | N/A | 0 (main bundle) |
| **dompurify** | 64 KB (ESM) | `await import('dompurify')` | **No — dynamic** | N/A | 0 (main bundle) |

### 2.3 Build Pipeline (single-bundle assumptions)

**`vite.config.ts` — `llamaCppBuildPlugin()` (lines 60-64):**
```js
// Rewrites script/link hrefs to flat paths
content.replace(/\/_app\/immutable\/bundle\.[^"]+\.js/g, './bundle.js');
content.replace(/\/_app\/immutable\/assets\/bundle\.[^"]+\.css/g, './bundle.css');
```
Then copies the single `bundle.*.js` and `bundle.*.css` to `../public/`.

**`scripts/post-build.sh`:**
```bash
rm -rf ../public/_app;       # Deletes ALL chunk files
rm ../public/favicon.svg;    # Favicon already inlined
rm -f ../public/index.html.gz;
```

### 2.4 Backend Static Handler (`packages/backend/src/handlers/static.ts`)

**Supports chunked mode already.** It:
- Serves any file by pathname (line 63: `existsSync(filePath)`)
- Returns correct MIME types for `.js`, `.css`, `.html`, fonts, images (lines 4-18)
- Has SPA fallback: returns `index.html` for non-API browser requests (lines 72-80)
- Has path traversal protection (lines 34-37)

No changes needed — the handler already works with any `_app/immutable/...` file path.

---

## 3. Proposed Changes

All changes are to `packages/frontend/` unless otherwise noted.

---

### 3.1 Tree-shaking Improvements (High Impact, Low Risk)

#### 3.1.1 Switch `lowlightAll` → `lowlightCommon`

**File:** `src/lib/utils/markdown-processor.ts`

| Current | Proposed |
|---|---|
| `import { all as lowlightAll } from 'lowlight'` | `import { common } from 'lowlight'` |
| `.use(rehypeHighlight, { languages: lowlightAll, ... })` | `.use(rehypeHighlight, { languages: common, ... })` |

**Impact:** Reduces registered highlight.js languages from 190 to ~30 (popular ones). Saves **~500 KB — 2 MB** depending on tree-shaking.

**Risk:** Some uncommon language blocks won't be highlighted. Fallback `highlightAuto()` still detects languages not in `common`? — actually `common` covers all widely-used languages. Any language not in `common` will just render as plain text.

#### 3.1.2 Convert highlight.js default imports to selective subpath imports

**Files:**
- `src/lib/utils/code.ts:1` → `import hljs from 'highlight.js'`
- `src/lib/components/app/content/SyntaxHighlightedCode.svelte:2` → `import hljs from 'highlight.js'`

Both only call `hljs.highlight(code, { language })` and `hljs.highlightAuto(code)`.

**Proposed:** Switch to deep imports from highlight.js:
```ts
import { highlight, highlightAuto } from 'highlight.js';
```
Or make entirely dynamic:
```ts
const hljs = await import('highlight.js');
```

Rollup cannot tree-shake `import x from 'lib'` default imports because it has no way to know which named exports are used through the default object. Switching to named or dynamic imports lets the bundler eliminate unused language grammars.

**Impact:** Could save **~1-2 MB** from the main bundle.

**Risk:** Some highlight.js plugins/APIs may not be reachable via deep imports. Need to verify `highlight()` and `highlightAuto()` are exported. They are — these are the primary API.

#### 3.1.3 Convert pdfjs-dist namespace import to dynamic import

**File:** `src/lib/utils/pdf-processing.ts:8`
```ts
import * as pdfjs from 'pdfjs-dist';
```

This file already has `if (browser)` guards and the worker is dynamically loaded. The main pdfjs module should also be dynamic:

```ts
const pdfjs = await import('pdfjs-dist');
```

The functions `convertPDFToText` and `convertPDFToImage` are only called when a user attaches a PDF file — not on initial page load.

**Impact:** Removes **~400-800 KB** from the main bundle. Must be weighed against the first-PDF latency of loading dynamically.

**Risk:** Low — pdfjs is only used in one file, already guarded with browser checks.

---

### 3.2 Chunked Mode Migration (High Impact, Medium Risk)

#### 3.2.1 Change `svelte.config.js`

| Current | Proposed |
|---|---|
| `bundleStrategy: 'single'` | Remove `bundleStrategy` (defaults to code-split) |

**Effect:** SvelteKit will output multiple files under `public/_app/immutable/`:
```
public/
  index.html
  _app/immutable/
    entry/app.XXXXXX.js
    start.XXXXXX.js
    chunks/vendor.XXXXXX.js
    chunks/scheduler.XXXXXX.js
    nodes/2.XXXXXX.js
    nodes/3.XXXXXX.js
    assets/root.XXXXXX.css
```

**Tradeoff:** More files on disk, but each smaller. Browser can cache them by content hash indefinitely (immutable). Initial load only downloads entry + layout chunk; route pages load on demand.

#### 3.2.2 Adapt `llamaCppBuildPlugin` in `vite.config.ts`

**Remove** the path-rewriting logic (lines 60-64) and the bundle-copying logic (lines 69-86). The plugin should:
- Still inline the favicon as base64 (lines 47-56 — keep this)
- Still add the guide comment (line 59 — keep this)
- **Remove** the regex that rewrites `/bundle.*.js` and `/bundle.*.css` paths
- **Remove** the file copy block for `bundle.*` files

For embedded (llama-server binary) use cases, consider leaving a **toggle**:
```ts
const BUNDLE_STRATEGY = process.env.BUNDLE_STRATEGY || 'single'; // 'single' | 'split'
```

But the simpler approach is to always use chunked mode — llama-server binary can still embed the single `index.html` (which references chunks by URL) if those files are also embedded.

#### 3.2.3 Update `scripts/post-build.sh`

**Remove** the `rm -rf ../public/_app` line. The chunk files under `_app/` must be preserved.

Optionally add a gzip step for `.js` and `.css` assets in `_app/immutable/` for servers that support pre-compressed files (llama-server).

#### 3.2.4 Add caching headers to backend static handler (optional)

**File:** `packages/backend/src/handlers/static.ts`

Content-hashed files under `/_app/immutable/` can be cached indefinitely:

```ts
if (pathname.includes('/_app/immutable/')) {
  return new Response(body, {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
```

This is optional but recommended for performance.

#### 3.2.5 Update `chunkSizeWarningLimit`

**File:** `vite.config.ts:104`

With code-splitting enabled, the current `chunkSizeWarningLimit: 3072` (3 MB) is too high. Lower to a more standard value:

```ts
chunkSizeWarningLimit: 500,  // Warn on chunks >500 KB
```

After the tree-shaking changes take effect, individual chunks should be well under 500 KB.

---

### 3.3 Low-Impact / Investigative Items

#### 3.3.1 KaTeX font inlining

`assetsInlineLimit: 32000` (32 KB) controls which assets get base64-inlined. Check the actual KaTeX woff2 font sizes:

```
ls -lh node_modules/.bun/katex@*/node_modules/katex/dist/fonts/*.woff2
```

If any font is >32 KB, it becomes a separate HTTP request instead of being inlined. Verify whether this is a problem (in chunked mode, external font requests are fine — in single mode, inlining avoids extra requests).

#### 3.3.2 Verify Zod 4 bundle contribution

Zod 4 is a substantial library. Verify its actual contribution to the frontend bundle by checking which imports are used. The backend dist shows Zod 4 makes up a large portion of its 479 KB.

#### 3.3.3 Optional: remark/rehype pipeline as async chunk

The entire markdown pipeline (`remark → rehype → rehypeHighlight → rehypeKatex → rehypeStringify`) weighs ~700 KB. If it were dynamically imported only when rendering markdown, it could be a separate async chunk. However, markdown rendering happens on virtually every chat message, so the gain is marginal — it would just shift the cost from initial load to first render.

---

## 4. Implementation Order

```
Phase 1: Tree-shaking (low risk, measurable gains)
├── 1a: Switch lowlightAll → lowlightCommon
├── 1b: Convert highlight.js default imports to named/dynamic
├── 1c: Convert pdfjs-dist to dynamic import
└── Verify: build and compare bundle sizes

Phase 2: Chunked mode (requires Phase 1 first for best results)
├── 2a: Remove bundleStrategy: 'single' from svelte.config.js
├── 2b: Adapt llamaCppBuildPlugin in vite.config.ts
├── 2c: Update post-build.sh
├── 2d: (optional) Add caching headers in static.ts
└── Verify: full build, test all routes, check chunk sizes

Phase 3: Investigative / Polish
├── 3a: Verify KaTeX font sizes
├── 3b: Adjust chunkSizeWarningLimit
└── 3c: Optional remark/rehype async splitting
```

---

## 5. Risk Assessment

| Change | Risk | Mitigation |
|---|---|---|
| 1a: lowlightAll → common | Low — some exotic languages lose highlighting | Languages fall back to no highlighting, not a crash |
| 1b: hljs default → named/dynamic | Low-medium — API surface may differ | Test after change; `highlight()` and `highlightAuto()` are primary API |
| 1c: pdfjs → dynamic | Low — only one usage site, already browser-guarded | First PDF attachment will have slight loading delay |
| 2a: Remove bundleStrategy | Medium — build pipeline assumes single bundle | Requires 2b + 2c to be done correctly |
| 2b/2c: Build pipeline change | Medium — could break deployment | Test both `bun run build` and served output |
| 2d: Caching headers | None — optional addition | No risk |

---

## 6. Files Changed Summary

| File | Type | Change |
|---|---|---|
| `packages/frontend/svelte.config.js` | Config | Remove `bundleStrategy: 'single'` |
| `packages/frontend/vite.config.ts` | Config | Remove path-rewriting/copy logic from plugin; adjust `chunkSizeWarningLimit` |
| `packages/frontend/scripts/post-build.sh` | Script | Remove `rm -rf ../public/_app` |
| `packages/frontend/src/lib/utils/markdown-processor.ts` | Source | `lowlightAll` → `lowlight/common` |
| `packages/frontend/src/lib/utils/code.ts` | Source | Default import → named/dynamic `highlight.js` |
| `packages/frontend/src/lib/components/app/content/SyntaxHighlightedCode.svelte` | Source | Default import → named/dynamic `highlight.js` |
| `packages/frontend/src/lib/utils/pdf-processing.ts` | Source | Static namespace → dynamic `pdfjs-dist` |
| `packages/backend/src/handlers/static.ts` | Source | (optional) Add immutable caching headers |

---

## 7. Measuring Success

| Metric | Before | Target After Phase 1 | Target After Phase 2 |
|---|---|---|---|
| Main JS bundle (entry chunk) | ~8 MB | ~5-6 MB | <1 MB (entry) + chunked per-route |
| Total JS transferred | ~8 MB | ~5-6 MB | ~5-6 MB (but loaded incrementally) |
| CSS bundle | ~1 MB | ~1 MB | <500 KB (per-route CSS) |
| Number of HTTP requests (JS+CSS) | 2 | 2 | ~10-20 (but cacheable) |
| Lighthouse "largest contentful paint" | Baseline | Slightly improved | Improved (parallel downloads) |
| Backend dist size | 479 KB | 479 KB (unchanged) | 479 KB (unchanged) |
