# Contributing to TaBiThA

Welcome to the **TaBiThA** monorepo! This guide covers architecture, conventions, and workflows to get you building, testing, and shipping.

---

## 🗺️ System Architecture

The TaBiThA monorepo consists of 8 Cloudflare Worker applications (7 SvelteKit apps plus a cron-only `scheduler` Worker) and 8 shared workspace packages managed with **Bun workspaces** and **Turborepo**:

```mermaid
graph TD
	subgraph Apps ["Applications (Cloudflare Workers)"]
		Editor["Editor (:1337)<br/>Translation Workbench & Rule Engine"]
		Ontology["Ontology (:3056)<br/>Concepts, Senses, & D1 DB"]
		Sources["Sources (:1947)<br/>Hebrew/Greek & Semantic Trees"]
		Targets["Targets (:1382)<br/>Target Language Lexicon & Forms"]
		Copilot["Copilot (:9000)<br/>AI Translation Assistant"]
		Www["Www (:1455)<br/>Public Marketing Site"]
		Survey["Survey (:1086)<br/>Blinded A/B Reviews & D1 DB"]
		Scheduler["Scheduler (cron only)<br/>Triggers Apps' Scheduled Work"]
	end

	subgraph SharedPackages ["Shared Workspace Packages"]
		Types["@tabitha/types<br/>Shared Domain & API Types"]
		Domain["@tabitha/domain<br/>Shared Domain Data & Helpers"]
		UI["@tabitha/ui<br/>Reusable Svelte 5 & daisyUI Components"]
		ApiClient["@tabitha/api-client<br/>Typed Inter-App HTTP Client"]
		Cors["@tabitha/cors<br/>Shared CORS Middleware"]
		AI["@tabitha/ai<br/>Shared LLM Client"]
		ViteConfig["@tabitha/vite-config<br/>Standardized Vite, Svelte, & Test Configs"]
		ESLintConfig["@tabitha/eslint-config<br/>Standardized ESLint Flat Config"]
		TSConfig["@tabitha/tsconfig<br/>Shared TypeScript Configs"]
	end

	subgraph External ["External"]
		Gateway["Cloudflare AI Gateway"]
		Vertex["Google Vertex AI"]
	end

	Editor --> Types
	Editor --> UI
	Editor --> ApiClient
	Editor --> Cors
	Ontology --> Types
	Ontology --> UI
	Ontology --> Cors
	Ontology --> AI
	Sources --> Types
	Sources --> UI
	Sources --> Cors
	Targets --> Types
	Targets --> UI
	Targets --> Cors
	Copilot --> Types
	Copilot --> UI
	Copilot --> AI
	Www --> Types
	Www --> UI
	Www --> ApiClient
	Editor --> Domain
	Ontology --> Domain
	Sources --> Domain
	Targets --> Domain
	Copilot --> Domain
	Domain --> Types

	Editor -.->|"REST / JSON"| Ontology
	Editor -.->|"REST / JSON"| Sources
	Editor -.->|"REST / JSON"| Targets
	Editor -.->|"REST / JSON"| Copilot
	Ontology -.->|"REST / JSON"| Sources
	Ontology -.->|"REST / JSON"| Targets
	Www -.->|"REST / JSON"| Sources
	Scheduler -.->|"Service binding (cron)"| Ontology

	AI --> Gateway --> Vertex
```

---

## 📂 Repository Structure

### Applications (`apps/`)

| App | Port | Local URL | Primary Responsibility |
| --- | --- | --- | --- |
| **`ontology`** | `3056` | [http://localhost:3056](http://localhost:3056) | Core linguistic knowledge base, concepts, word senses, definitions, and rule sets. Backed by Cloudflare D1 SQLite. |
| **`targets`** | `1382` | [http://localhost:1382](http://localhost:1382) | Target language generation engine, surface form inflection, and target lexicon. Backed by Cloudflare D1 SQLite. |
| **`sources`** | `1947` | [http://localhost:1947](http://localhost:1947) | Original Biblical language texts (Hebrew/Aramaic/Greek), semantic trees, and verse encodings. Backed by Cloudflare D1 SQLite. |
| **`editor`** | `1337` | [http://localhost:1337](http://localhost:1337) | Interactive translation workbench, clause parser, rule processor, and UI. |
| **`copilot`** | `9000` | [http://localhost:9000](http://localhost:9000) | AI translation guidance, theological constraint checking, and LLM calls via `@tabitha/ai` and the Cloudflare AI Gateway. |
| **`www`** | `1455` | [http://localhost:1455](http://localhost:1455) | Public-facing marketing/informational site. |
| **`survey`** | `1086` | [http://localhost:1086](http://localhost:1086) | Link-only blinded A/B reviews: reviewers score two outputs per item, and only the results link shows which was which. Backed by Cloudflare D1 SQLite. See [ADR 0024](docs/decisions/0024-survey-app.md). |
| **`generator`** | `1966` | — | Plain Worker (not SvelteKit) that generates English verse text with TBTA's engine compiled to WebAssembly. Sources reaches it through a service binding, locally too, so start it alongside sources to try generation. See [`apps/generator/README.md`](apps/generator/README.md). |
| **`scheduler`** | — | — | Cron-only plain Worker (not SvelteKit) that triggers each app's scheduled work through a service binding. See [`apps/scheduler/README.md`](apps/scheduler/README.md) and [ADR 0018](docs/decisions/0018-scheduled-work-via-scheduler-worker.md). |

### Shared Packages (`packages/`)

| Package | Purpose |
| --- | --- |
| **`@tabitha/types`** | Universal TypeScript interfaces for linguistic concepts, clauses, tokens, references, and API payloads. Type definitions only. |
| **`@tabitha/domain`** | Shared domain data and helpers: source-text and target-project registries, primary ids and groupings, Bible books and USFM codes, audiences, TBTA's syntactic category numbers, reference parsing and ordering, and shared regex patterns. |
| **`@tabitha/ui`** | Shared Svelte 5 components (buttons, badges, concept cards, headers, layouts) styled with daisyUI 5. |
| **`@tabitha/api-client`** | Typed HTTP client for inter-service communication across applications. Server-side calls go through service bindings ([ADR 0023](docs/decisions/0023-cross-app-calls-via-service-bindings.md)). |
| **`@tabitha/auth`** | `DB_Auth`'s schema (D1 migrations in `packages/auth/migrations/`), the Better Auth configuration, and the per-app permission lookup, shared by every app that signs in ([ADR 0027](docs/decisions/0027-shared-auth-db-via-tabitha-auth.md)). |
| **`@tabitha/cors`** | Shared CORS middleware for Cloudflare Worker request handlers. |
| **`@tabitha/noindex`** | `X-Robots-Tag: noindex` SvelteKit handle for the tool and API apps. |
| **`@tabitha/ai`** | Shared LLM client (`generate_json`, `generate_text`) routing every app's AI calls through the Cloudflare AI Gateway to Vertex AI. |
| **`@tabitha/vite-config`** | Standardized configuration helpers for Vite and SvelteKit (`vite.config.js`, which holds the SvelteKit config since SvelteKit 3), Vitest, and Playwright (`playwright.config.js`). |
| **`@tabitha/service-worker`** | The shared service worker each PWA app registers from `src/service-worker/index.ts`: precaching plus network-first for an allowlist of GET paths. |
| **`@tabitha/eslint-config`** | Centralized ESLint flat configuration ensuring consistent formatting and quality rules. |
| **`@tabitha/tsconfig`** | Base TypeScript configurations (`base.json`, `svelte.json`, and `sveltekit-app.json` for the SvelteKit apps). |

### Tooling & Scripts (`tools/` & `scripts/`)

| Directory | Purpose |
| --- | --- |
| **`tools/databases`** | Point-in-time SQLite snapshot dumps (`snapshots/`), source datasets (`data/`), and TBTA-to-TaBiThA ETL migrations (`migrations/`). |
| **`scripts/dx`** | Developer experience, database loading, and maintenance scripts: setup wizard (`setup.ts`), environment generator (`setup_env.ts`), doctor (`doctor.ts`), server menu (`dev_menu.ts`), D1 snapshot loader (`db_load.ts`), D1 inspector (`db_status.ts`), local R2 object seeder (`r2_load.ts`), safe updater (`update_safe.ts`), favicon generator (`generate_favicons.ts`), and PWA manifest icon generator (`generate_manifest_icons.ts`). |
| **`scripts/audits`** | Automated security scanners (`check_secrets.ts`), Cloudflare linters (`check_cloudflare.ts`), cookie & storage linters (`check_storage.ts`), philosophy rules (`check_philosophies.ts`), and badge sync (`check_readme_badges.ts`) along with colocated unit tests (`*.test.ts`). |
| **`scripts/ci`** | CI/CD test coverage reporting (`report_coverage.ts`). |

### Documentation (`docs/`)

| Directory | Purpose |
| --- | --- |
| **`docs/decisions`** | Architecture Decision Records (ADRs) — the trade-offs considered and why we landed where we did on notable technical choices. See [`docs/decisions/README.md`](docs/decisions/README.md) for the format. |

---

## 🚀 Quick Setup for New Contributors

### 1. Prerequisites

- **Bun**
- **SQLite3 CLI** (`sqlite3`)
- **Node.js** (Windows only)

> **Windows:** `bun run db:load`/`db:load:<app>` runs its Wrangler/Miniflare step via the system `node` binary rather than Bun, working around an unresolved Bun-on-Windows bug — see [ADR 0011](docs/decisions/0011-windows-db-load-node-fallback.md). No extra setup needed, but `node` must be on `PATH`. On macOS/Linux, Bun handles everything and Node.js isn't required at all.

### 2. Bootstrap Workspace

```bash
# 1. Install dependencies
bun install

# 2. Automated onboarding (creates .env.local + loads D1 SQLite databases + seeds local R2 buckets + verifies setup)
bun run setup

# 3. Check environment health
bun run check:doctor
```

### 3. Start Development Servers

```bash
# Start all 7 web apps and the generator Worker concurrently
bun run dev

# Interactive launcher (choose presets e.g. Editor + Ontology)
bun run dev:menu

# Or start an individual app
bun run dev:editor
bun run dev:ontology
bun run dev:sources
bun run dev:targets
bun run dev:copilot
bun run dev:www
bun run dev:survey

# The generator Worker, which sources' text generation calls
bun run dev:generator

# The cron-only scheduler Worker (wrangler dev --test-scheduled; see apps/scheduler/README.md)
bun run dev:scheduler
```

> **Windows:** avoid using the specific dev commands (eg. `dev:ontology`) -- always run through `dev` or `dev:menu` instead. The way bun handles `--filter` can make the terminal ignore user input, including Ctrl+C, and cause the process to hang or orphan the vite process. WSL2 sidesteps Windows-native tooling issues like this one entirely, at the cost of a separate Linux-side setup (see [ADR 0011](docs/decisions/0011-windows-db-load-node-fallback.md) for another example of this same class of issue).

dev ports are not random.

### 4. Local Permissions for Ontology and Sources (first time only)

`bun run setup` loads schema and app data, but never seeds real user grants — those only exist in production, so a fresh local Auth DB starts with nobody authorized. Sign in to Ontology (`http://localhost:3056`) or Sources (`http://localhost:1947`) with Google once; a `401` on any `/protected` page is expected. Fix it with:

```bash
bun run db:grant your.email@example.com
```

Grants every Ontology and Sources permission to that email in your local Auth D1 only — production is untouched. Add `--app=ontology` or `--app=sources` to grant only one app's. Every app shares one local Auth D1, as in production ([ADR 0027](docs/decisions/0027-shared-auth-db-via-tabitha-auth.md)), so signing in to one local app signs you in to all of them. Re-run after any `bun run db:load`/`db:load:<app>` that loads Ontology or Sources, since it rebuilds the local Auth D1, which resets local grants and signs you out: local Better Auth users and sessions live in the same Auth D1.

### 5. Local R2 Objects (Ontology's and Sources' `/downloads` pages)

Wrangler's local Miniflare R2 emulation starts out empty, so any UI backed by an `r2_buckets` binding (Ontology's and Sources' `/downloads` pages, backed by `R2_db_backups`) has nothing to list locally by default. `bun run setup` seeds it automatically, but `bun run db:load`/`db:load:<app>` does not (it only reloads D1) — re-seed manually afterward:

```bash
bun run r2:load
```

The loader copies each local D1 sqlite file into local R2 as a backup object, so it needs those D1 databases already loaded (`bun run db:load`) first. Pass an app to seed only its files: `bun run r2:load sources`.

---

## 📐 Development Guidelines & Philosophies

All contributions should adhere to the **15 TaBiThA Development Philosophies** and coding standards defined in [**`AGENTS.md`**](AGENTS.md).

### Core Standards Quick Summary

- **The 15 Philosophies**: see [AGENTS.md](AGENTS.md) for definitions and examples of each.
- **Indentation & Formatting**: Literal `tab` characters for all indentation; `'single'` quotes; **no trailing semicolons**.
- **Naming**: `snake_case` for functions/methods/variables/files; `PascalCase` strictly for Svelte components and TS types.
- **SQL**: keywords in `ALL CAPS` (`SELECT … FROM … WHERE`), in `.sql` migrations and in SQL inside `.ts`/`.js`/`.svelte` string literals alike; `bun run check:sql-case` flags lowercase ones. Generated files keep their generator's casing.
- **Testing Standard**:
  - **Unit Tests (`*.test.ts`)**: 100% pure, fast in-memory Vitest tests without network or database dependencies.
  - **E2E Tests (`*.spec.ts`)**: Multi-service browser integration tests executed via Playwright.

👉 **Complete Definitions & Code Examples**: See the canonical [**`AGENTS.md`**](AGENTS.md) at the repository root.

---

## 🤖 AI-Assisted Development

TaBiThA is set up to make AI coding agents effective contributors here, whichever tool you use — none of this requires adopting any particular agent, it's infrastructure that's there if you want it.

### `AGENTS.md` — the shared source of truth

[**`AGENTS.md`**](AGENTS.md) is the canonical constitution for this repo: the 15 development philosophies, architecture and package boundaries, and secrets-vs-config rules. It's written for humans first (README and this guide both link to it), but its filename is also a convention several AI coding agents auto-discover and load as project context — so pointing an agent at this repo tends to get you conventions-aware output without extra prompting.

### `.claude/skills/` — narrower, task-scoped guidance

Some conventions are too specific to belong in AGENTS.md but still worth writing down once — e.g. `.claude/skills/typography/SKILL.md` covers when `prose` belongs on an element vs. when to escape it with `not-prose`. These are loaded contextually by Claude Code when relevant. Add a new skill here when you notice an agent (or a human) repeatedly getting a narrow, specific convention wrong.

Several skills document a specific library's usage patterns and pin the version they cover in their frontmatter (e.g. `svelte: 5.x`, `tailwindcss: 4.x`). If a PR bumps one of those libraries to a new **major** version, review the matching skill alongside it — a `bun run update`/`bun run update:safe` run only advances dependencies within their existing SemVer range, so it never triggers this on its own. daisyUI guidance isn't vendored here: it comes from daisyUI's official Claude Code plugin, which the tracked `.claude/settings.json` enables for everyone working in the repo, and which tracks daisyUI's own releases. Enabling a plugin there doesn't download it, so `bun run setup` installs any missing project plugin when the `claude` CLI is on your PATH, and `bun run doctor` warns when one is missing.

### `docs/decisions/` — don't relitigate settled choices

Architecture Decision Records capture the "why" behind non-obvious technical choices. Worth checking before you (or an agent) re-derive a decision that's already been made — see [`docs/decisions/README.md`](docs/decisions/README.md).

### The safety net: automated enforcement

`scripts/audits/check_philosophies.ts`, run as part of `bun run check:audits` (locally and in CI), mechanically enforces several of the 14 philosophies. This applies equally to human- and AI-authored code, which is what keeps "let an agent try it" low-risk here — drift gets caught by the same gate either way.

### Commit messages

The IDE's AI commit-message generation is already wired to the repo's conventions — see [Commit Message Guidelines](#️-commit-message-guidelines-why-first-philosophy) above.

---

## 🌱 Branching Strategy

TaBiThA follows a lightweight GitHub Flow:

- 🔒 `main` is always deployable.
- 🌿 **Regular work**: branch off `main` → make your changes → open a PR targeting `main` → review + `bun run precommit`/CI pass → squash-merge (branch auto-deletes). Naming your branch is up to you.
- 🚑 **Hotfixes/patches**: urgent production fixes may skip the PR and push straight to `main` — enabled by GitHub's existing admin bypass on branch protection, not a separate rule to configure. Non-admins still go through a PR.

---

## ✍️ Commit Message Guidelines ("Why-First" Philosophy)

Git diffs show *what* code changed; commit messages should explain **why** the change was made and the technical decisions behind it.

### Standard Structure

```git
<type>(<scope>): <short summary of WHAT changed (max 50-72 chars)>

[WHY]: Explain the problem, root cause, or missing capability that required this change.


[HOW/SOLUTION]: Key technical decisions, trade-offs, and architectural choices.

[IMPACT/VERIFICATION]: (Optional) Benchmarks, test coverage metrics, or side effects.
```

### Common Types

- `feat`: New user or system capability
- `fix`: Bug fix or error resolution
- `perf`: Performance optimization or speedup
- `refactor`: Code restructuring with no behavior changes
- `test`: Adding or updating test suites
- `docs`: Documentation or comment updates
- `chore`: Tooling, dependency updates, or configuration

### Convenient Git Commit Template (`.gitmessage`)

`bun run setup` registers the repo's `.gitmessage` template (`git config commit.template .gitmessage`) — `git commit` then opens pre-populated with prompts and type reminders. Lines starting with `#` are stripped by Git.

### ✨ AI Commit "Easy Button" in IDE

If you use the **Generate ✨** button in the VS Code / IDE Source Control panel, the workspace settings (`.vscode/settings.json`) are already pre-wired to feed `.gitmessage` and the "Why-First" instructions into the AI generator:

1. Stage your changes in Git / Source Control.
2. Click **Generate ✨** in the commit message box.
3. The AI reads your staged diff and automatically drafts a structured `<type>(<scope>)`, `[WHY]`, and `[HOW/SOLUTION]` commit message.

---

## 🛠️ Common Contributor Workflows

### How to Add a New Shared Component

1. Create your component in `packages/ui/src/lib/<Component>.svelte`.
2. Export it from `packages/ui/src/index.ts`.
3. Use it in any app:

   ```svelte
   <script lang="ts">
   	import { ConceptBadge } from '@tabitha/ui'
   </script>

   <ConceptBadge label="write-01" />
   ```

### How to Add or Update Shared Domain Types

1. Add interfaces/types in `packages/types/src/`.
2. Re-export them from `packages/types/src/index.ts`.
3. In any application:

   ```typescript
   import type { Concept, LinguisticEntity } from '@tabitha/types'
   ```

`@tabitha/types` holds type definitions only. A constant, lookup table, or helper function goes in `packages/domain/src/` instead, along with any type derived from it (for example `SourceText` from `SOURCE_TEXTS`). Export it from `packages/domain/src/index.ts` and, if consumers import it by subpath, add the subpath to `packages/domain/package.json`'s `exports`.

### How to Add a New App

Apps under `apps/*` are picked up automatically by Bun workspaces, Turborepo, CI's change scoping, and most audits, but several places list apps by hand, and some tooling assumes every app is SvelteKit. Work through this list so a new app isn't silently skipped, and doesn't wander into tooling meant for another kind of app.

**Every app:**

1. **`package.json`** named `@tabitha/<app>`, with at least `check`, `check:lint`, `build`, `test`, and `precommit`. Workers Builds runs `bun install && bun run build` before deploying, so a missing `build` fails the deploy, and CI's Production Bundle Build runs the same `build`. A SvelteKit app's `build` is `bun run --bun vite build`, so production, CI and previews all build under the Bun runtime.
2. **`wrangler.jsonc`** with `compatibility_date` and `nodejs_compat` (`bun run check:cloudflare` enforces both). Secrets go through `wrangler secret put`, never `vars`.
3. **`.env`** following the two-tier convention in `AGENTS.md`; local values go in `.env.local`, never `.dev.vars` (gitignored as a safety net only).
4. **Hardcoded lists**: `search_dirs` in `scripts/audits/check_philosophies.ts`, a `dev:<app>` script in the root `package.json`, and `desired_apps` in `tools/workers/config.ts`. An app with D1 also goes in `apps_config` in `scripts/dx/db_load.ts` and `APP_NAMES` in `scripts/dx/db_status.ts`, or its local database is never built.
5. **Docs**: the apps list in `AGENTS.md`, the diagram, apps table, and dev commands here, and the app sections of the root `README.md`.
6. **Workers Builds**: before the app's PR merges, run `bun run apply:run` in `tools/workers`. It creates the app's Worker with placeholder code and connects it to the repo, so the merge itself deploys the app. See [`tools/workers/README.md`](tools/workers/README.md#adding-a-new-apps-worker).

**A SvelteKit app, additionally:** a port in `packages/vite-config/ports.js`, entries in `scripts/dx/dev_multi.ts`, `scripts/dx/dev_menu.ts`, `scripts/ci/run_e2e.ts` (if it has e2e tests), and `scripts/dx/doctor.ts`, a letter in `scripts/dx/lib/brand_mark.ts` (see "How to Generate an App's Icons" below), and `build:preview` (`bun run build`, kept as its own Turbo task so CI's shared cache never hands a Preview a build made with `.env.local`)/`deploy:preview` plus a `previews` block in `wrangler.jsonc` if it should get per-PR previews ([ADR 0020](docs/decisions/0020-per-pr-worker-previews.md)).

**A plain Worker (like `apps/scheduler`), deliberately not:** don't define `prepare`, `dev:e2e`, `test:e2e`, or `deploy:preview`, and don't add it to the port registry, `dev_multi`, `dev_menu`, `run_e2e`, `doctor`, or `brand_mark` — each assumes a SvelteKit dev server, and `deploy:preview` would enroll it in CI's preview deploy. Extend `@tabitha/tsconfig/base.json` and use `tsc --noEmit` for `check`, and something like `wrangler deploy --dry-run --outdir dist` for `build`.

### How to Add a New App-Level Configuration

Every SvelteKit app uses `@tabitha/vite-config` and `@tabitha/eslint-config` to eliminate boilerplate (`apps/scheduler`, a plain Worker, uses only the ESLint and TypeScript configs):

- `vite.config.js`:

  ```javascript
  import { create_app_vite_config } from '@tabitha/vite-config'
  import { PORTS } from '@tabitha/vite-config/ports'

  export default create_app_vite_config({ port: PORTS.editor.port })
  ```

  SvelteKit's own options (the Cloudflare adapter, version polling) are built in; pass app-specific ones as `kit`. There's no `svelte.config.js`: SvelteKit 3 reads its config from the Vite plugin.

- `tsconfig.json` (the shared base holds `strict`, `types` and `include`; SvelteKit only accepts the service-worker `exclude` when it's in the app's own file, so leave that line out if the app has no worker):

  ```json
  {
  	"extends": ["$app/tsconfig", "@tabitha/tsconfig/sveltekit-app.json"],
  	"exclude": ["src/service-worker"]
  }
  ```

- `eslint.config.js`:

  ```javascript
  import tabithaConfig from '@tabitha/eslint-config'

  export default tabithaConfig
  ```

### How to Generate an App's Icons

Every app's favicon and PWA manifest icons are generated, not hand-drawn: a shared brand mark (CANIL red, the app's initial letter, a small "T" for TaBiThA) is defined once in `scripts/dx/lib/brand_mark.ts` and rendered by two scripts.

1. Add the new app's initial letter to `APP_LETTERS` in `scripts/dx/lib/brand_mark.ts`.
2. Run `bun run gen:favicons` to write `apps/<app>/static/favicon.svg`, then reference it from `app.html`:

   ```html
   <link rel="icon" type="image/svg+xml" href="%sveltekit.assets%/favicon.svg" />
   ```

3. Run `bun run gen:manifest-icons` to write `apps/<app>/static/icon-192.png`, `icon-512.png`, and `icon-maskable-512.png`, then reference the 192px one for iOS home-screen installs:

   ```html
   <link rel="apple-touch-icon" href="%sveltekit.assets%/icon-192.png" />
   ```

4. If the app is installable, list the three generated files under `icons` in its `static/manifest.webmanifest` and link that from `app.html` (see `apps/ontology` for a complete example):

   ```html
   <link rel="manifest" href="%sveltekit.assets%/manifest.webmanifest" />
   ```

Only the letter needs choosing per app — color, shape, and sizing are shared, so the same two commands work for every app added to the monorepo.

### How to Add i18n to an App

UI text is translated with [Paraglide JS](https://paraglidejs.com/sveltekit), and the locale comes from the browser ([ADR 0019](docs/decisions/0019-i18n-via-paraglide.md)). `apps/copilot` is the reference implementation.

1. Copy `apps/copilot/project.inlang/settings.json` into the app. Keep `packages/ui/messages` first in `pathPattern`, so the shared `@tabitha/ui` strings are compiled in. Inlang writes its own `.gitignore`, `README.md`, and cache into that folder; only `settings.json` is committed.
2. Add `messages/en.json` and `messages/id.json` using `snake_case` keys, and use them as `import { m } from '#lib/paraglide/messages.js'` → `m.some_key()`.
3. Pass `i18n: true` to `create_app_vite_config`.
4. Change the `check` script to `bun run prepare && tabitha-compile-messages && bun run check:svelte`, so svelte-check can see the generated modules. Keep the compile out of `prepare`: `bun install` runs `prepare` and can start it before Paraglide's dependencies finish linking, which fails the install.
5. In `hooks.server.ts`, add a `handle` that wraps `paraglideMiddleware` and replaces `%paraglide.lang%`, and set `<html lang="%paraglide.lang%">` in `app.html` (copy both from copilot).
6. In the root `+layout.svelte`, call `set_ui_messages(m)` from `@tabitha/ui`.

A new `@tabitha/ui` string goes into both `packages/ui/messages/*.json` files, and components read it through `get_ui_messages()`.

### How to Record an Architecture Decision

When you make a choice where the "why" isn't obvious from the code alone — picking between two viable approaches, deliberately deferring a capability, or a convention a future contributor might second-guess — capture it as an ADR:

1. Add `docs/decisions/NNNN-short-title.md`, numbered sequentially, following the format in [`docs/decisions/README.md`](docs/decisions/README.md) (Status, Context, Decision, Alternatives considered, Consequences).
2. Link it from any related ADRs, and from PR/commit descriptions where relevant.

### Semantic Versioning for the Ontology

The Ontology uses a three-part semantic version number (`MAJOR.MINOR.PATCH`), and each part increments for a different kind of change:

- `MAJOR` gets bumped when there is a breaking change to the schema that requires being packaged with a new TBTA executable to read the data properly. For example, if the rule tables are removed, or a column is renamed or removed.
- `MINOR` gets bumped when there is a non-breaking change to the schema. For example, if we add a log table to record changes made to concepts, or we add another column to Properties.
- `PATCH` gets bumped when any concept data changes, such as adding or removing concepts, or updating properties of existing concepts, such as glosses, usage, or other metadata. Changes to things like the Examples or How-to information should not bump the patch version. When TBTA sees a new Ontology and it detects that concepts were added or removed, it will automatically adjust the target-language mappings accordingly.

The `PATCH` bumps are handled automatically through the changes tracking system. A `MAJOR` or `MINOR` bump will need to be decided and updated manually through the web app.

### Making local changes to Database schemas

Locally, every app reads its D1 databases from Miniflare SQLite files under `.wrangler/state/` at the repo root, one folder shared by every app, so a database two apps bind (`DB_Auth`) is one database locally, as in production. `bun run db:load` fills those files from the SQL snapshots in `tools/databases/snapshots/`, matching each snapshot to the `database_name` in the app's `wrangler.jsonc` (`<database_name>.tabitha.sqlite.sql`), or using the pin in `tools/databases/manifest.json`'s `pinned_snapshots` (Ontology and Sources). Auth, Survey and Ontology (below) are owned by Wrangler migration files. Sources and Targets are built by the ETL scripts in `tools/databases/migrations/`, on top of the tables the TBTA export already ships. So a schema change to those has two parts: change your local database so you can build against it, and change the migration script so the next migration run builds the same schema.

The process for the Auth db is a bit different and described below.

#### Auth

`DB_Auth` is owned by D1 migrations, in `packages/auth/migrations/` ([ADR 0021](docs/decisions/0021-better-auth-sessions-in-d1.md), [ADR 0027](docs/decisions/0027-shared-auth-db-via-tabitha-auth.md)), not by a snapshot. It is a single, undated database shared by production and Previews, so a schema change reaches it as its own step.

To change its schema:

1. Add the next numbered file in `packages/auth/migrations/`, whichever app it's for. Never edit a migration that has been applied, and never drop a table that holds real data: `User_Permissions` holds the real grants.
2. Rebuild the local Auth D1 from the migrations and grant your permissions again, since the rebuild also resets local Better Auth users and sessions:

   ```bash
   bun run db:load:ontology
   bun run db:grant your.email@example.com
   ```

3. Apply it to the remote database before the code that needs it merges, from `apps/ontology`:

   ```bash
   bunx wrangler d1 migrations apply DB_Auth --remote
   ```

To give people Ontology or Sources access in production, use the remote counterpart of `db:grant`, naming the app the same way. It needs Cloudflare access to the account, prints the SQL and stops unless `--apply` is passed, and is safe to re-run:

```bash
bun run db:grant:remote --app=ontology --apply 'person@example.org=Their Name' 'other@example.org=Other Name'
```

Each email is its own user (emails are stored lowercase), so someone with two addresses is listed twice. By default it grants only `PROTECTED_ACCESS`. Concept permissions are a special case, so name them explicitly: `--permissions=PROTECTED_ACCESS,ADD_CONCEPT,UPDATE_CONCEPT,DELETE_CONCEPT`.

#### Survey

`DB_Survey` is owned by D1 migrations too, in `apps/survey/migrations/` ([ADR 0024](docs/decisions/0024-survey-app.md)). The same rules apply: add the next numbered file, never edit an applied one, rebuild locally with `bun run db:load:survey`, and run `bunx wrangler d1 migrations apply DB_Survey --remote` from `apps/survey` before the code that needs it merges.

#### Ontology

The live `DB_Ontology` is the single source of truth and is never replaced ([ADR 0025](docs/decisions/0025-ontology-d1-single-source-of-truth.md)), so its schema changes are D1 migrations in `apps/ontology/migrations/ontology/`, applied in place. Locally, `bun run db:load:ontology` loads the pinned snapshot and then applies any newer migrations. The steps are in that folder's [README](apps/ontology/migrations/ontology/README.md). Classic TBTA downloads this database every night through the backups, so check with the TBTA maintainers before changing a table it reads.

To get newer Ontology data locally and in CI, move the pin: the nightly backup uploads a full copy of each version to the private `db-backups-private` R2 bucket. Run `bun run fixture:ontology <version>` from `tools/databases` (it needs Cloudflare R2 access) to derive the smaller fixture (a sample of the examples, and no change history) and `bun run r2:push snapshots` to upload it, then a PR points `pinned_snapshots.DB_Ontology` at it and lists it in `manifest.json`'s `snapshots`. The pin is a test fixture, so it only moves when a test needs newer data. Sources works the same way, with one pin per text: `bun run fixture:sources` builds all three from the texts' live versions, and each is uploaded and pinned the same way.

#### Sources

New schema changes are D1 migrations in `apps/sources/migrations/sources/`, applied to each source text's database. Locally, `bun run db:load:sources` loads the snapshots and then applies them. The steps are in that folder's [README](apps/sources/migrations/sources/README.md), including what to do after a migration run replaces the databases.

#### Targets

There are two options for locally testing a schema change to these databases:

1. Alter the tables in the existing db in .wrangler using 'DB Browser for Sqlite' or another similar program.
2. Locally re-run the whole migration after making the sql changes in the migration scripts. See [`tools/databases/README.md`](tools/databases/README.md) for more details.

---

## 🧪 Pre-Commit / Pre-PR Verification Gate

Before submitting a Pull Request, run the automated 1-command verification gate:

```bash
# Runs the full verification pipeline:
# 1. Typecheck, lint, and security/audit scan all packages (bun run check)
# 2. Run all in-memory unit test suites (bun run test)
# 3. Verify production Cloudflare Worker builds (bun run build)
bun run precommit
```

🚀 **Pro tip:** while iterating, `bun run ci` runs the same scoped subset of that pipeline CI will actually run for your change (see [ADR 0008](docs/decisions/0008-ci-change-scoping.md)) — faster, but `bun run precommit` is still the one to run before opening a PR, since it always runs everything.
