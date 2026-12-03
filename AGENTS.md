# TaBiThA Monorepo Constitution & Development Philosophies

Welcome to the **TaBiThA** engineering workspace. This document serves as the **Canonical Single Source of Truth (SSOT)** for both developers and AI pair programmers across all applications and shared packages in this monorepo.

---

## 🏛️ 15 Core Development Philosophies

All code written in this repository should adhere to the following 15 foundational philosophies:

### 1. Self-contained components

Parents manage layout, grid positioning, and context; components encapsulate their own behavior, internal state, and daisyUI styling.

```svelte
<!-- Page.svelte: Layout and structure -->
<div class="grid grid-cols-3 gap-4">
	<ConceptCard {concept} />
</div>

<!-- ConceptCard.svelte: Self-contained styling & local state -->
<script lang="ts">
	let { concept }: { concept: Concept } = $props()
	let is_expanded = $state(false)
</script>

<article class="card bg-base-100 shadow-sm border border-base-200">
	<div class="card-body">
		<h2 class="card-title">{concept.label}</h2>
		<button
			type="button"
			onclick={() => (is_expanded = !is_expanded)}
			class="btn btn-sm btn-ghost"
		>
			{is_expanded ? 'Show Less' : 'Show More'}
		</button>
	</div>
</article>
```

---

### 2. Normalized data

Keep data normalized as close to the source as possible with deterministic, side-effect-free transformations.

```typescript
// Normalized entities by unique ID
type EntityState = {
	by_id: Record<string, Word>
	all_ids: string[]
}

// Deterministic, pure updater
const normalize_words = (raw_words: Word[]): EntityState => ({
	by_id: Object.fromEntries(raw_words.map(w => [w.id, w])),
	all_ids: raw_words.map(w => w.id)
})
```

---

### 3. Tabs for indentation

Use literal `tab` characters for indentation across all TypeScript, JavaScript, CSS, JSON, and Svelte files. (Individual developers configure visual display width in their own editors).

```typescript
export const get_entity_id = (entity: SourceEntity): string => {
	const sanitized_id = entity.id.trim().toLowerCase()
	return sanitized_id
}
```

---

### 4. Code over comments

Self-documenting code with descriptive naming is preferred over excessive commenting. Write code that makes intent instantly clear.

```typescript
// ❌ Avoid: Vague names patched with comments
// Check if word is valid and not expired
const check = (w: Word) => w.s === 'active' && w.exp > Date.now()

// ✅ Preferred: Intention revealed directly by naming
const is_word_active_and_unexpired = (word: Word): boolean => {
	const is_active = word.status === 'active'
	const is_not_expired = word.expires_at > Date.now()
	return is_active && is_not_expired
}
```

---

### 5. Classes at the end of elements

In Svelte templates, place `class="..."` after functional attributes, event handlers, and data bindings to prioritize behavioral readability first.

```svelte
<!-- ❌ Avoid -->
<button class="btn btn-primary btn-sm" type="submit" disabled={is_loading} onclick={handle_save}>
	Save
</button>

<!-- ✅ Preferred -->
<button
	type="submit"
	disabled={is_loading}
	onclick={handle_save}
	class="btn btn-primary btn-sm"
>
	Save
</button>
```

---

### 6. Guard clauses over nested logic

Favor early returns and guard clauses to keep control flow flat, scannable, and avoid deep nesting pyramids.

```typescript
// ❌ Avoid nested pyramid
const process_concept = (concept: Concept | null) => {
	if (concept) {
		if (concept.is_verified) {
			return concept.label.toUpperCase()
		}
	}
	return null
}

// ✅ Flat flow with guard clauses
const process_concept = (concept: Concept | null): string | null => {
	if (!concept) return null
	if (!concept.is_verified) return null

	return concept.label.toUpperCase()
}
```

---

### 7. Strict domain typing

Model linguistic entities (`Concept`, `SourceEntity`, `Word`, `Clause`) with explicit TypeScript types and discriminating unions. Avoid `any` or `as any`.

```typescript
type BaseEntity = {
	readonly id: string
	readonly created_at: number
}

export type LinguisticEntity =
	| ({ readonly kind: 'concept'; readonly label: string } & BaseEntity)
	| ({ readonly kind: 'word'; readonly lemma: string; readonly pos: string } & BaseEntity)
	| ({ readonly kind: 'source_entity'; readonly source_uri: string } & BaseEntity)

export const resolve_display_label = (entity: LinguisticEntity): string => {
	switch (entity.kind) {
		case 'concept':
			return entity.label
		case 'word':
			return `${entity.lemma} (${entity.pos})`
		case 'source_entity':
			return entity.source_uri
	}
}
```

---

### 8. Semantic HTML & daisyUI 5

Leverage native HTML elements (`<dialog>`, `<article>`, `<nav>`, `<aside>`) styled via daisyUI 5 component classes (`modal`, `card`, `btn`, `badge`).

```svelte
<dialog open class="modal modal-bottom sm:modal-middle">
	<div class="modal-box">
		<h3 class="font-bold text-lg">Confirm Action</h3>
		<p class="py-4">Are you sure you want to delete this entity?</p>
		<div class="modal-action">
			<form method="dialog" class="flex gap-2">
				<button value="cancel" class="btn btn-ghost">Cancel</button>
				<button value="confirm" class="btn btn-error">Confirm</button>
			</form>
		</div>
	</div>
</dialog>
```

---

### 9. Limit use of `if`

Consider lookup tables, object maps, pattern matching, or polymorphism before resorting to long chains of `if`/`else` statements.

```typescript
// ❌ Avoid long if/else chains
const get_badge_class = (status: string) => {
	if (status === 'active') return 'badge-success'
	if (status === 'pending') return 'badge-warning'
	if (status === 'archived') return 'badge-neutral'
	return 'badge-ghost'
}

// ✅ Preferred: Object map / dictionary lookup
const STATUS_BADGE_MAP: Record<string, string> = {
	active: 'badge-success',
	pending: 'badge-warning',
	archived: 'badge-neutral',
} as const

const get_badge_class = (status: string): string =>
	STATUS_BADGE_MAP[status] ?? 'badge-ghost'
```

---

### 10. `snake_case` for functions, variables, and files

Use `snake_case` for all function, method, variable, file, and directory names. Reserve `PascalCase` strictly for Svelte component names and TypeScript types/interfaces.

```typescript
// Types in PascalCase
type ConceptPayload = {
	concept_id: string
	root_term: string
}

// Variables and functions in snake_case
const default_payload: ConceptPayload = {
	concept_id: 'c_101',
	root_term: 'lexicon',
}

export const fetch_concept_data = async (payload: ConceptPayload): Promise<Concept> => {
	const response_data = await fetch(`/api/concepts/${payload.concept_id}`)
	return response_data.json()
}
```

---

### 11. Pure functions

Functions should be pure and free of side effects wherever practical. Receive one argument (destructuring an options object if multiple inputs are needed) and return one value. ESLint enforces the one-argument half for named functions and class methods; inline callbacks keep whatever shape their API gives them (a sort comparator, `reduce`).

```typescript
type FormatWordOptions = {
	readonly word: Word
	readonly prefix?: string
}

// Pure: depends only on input, single options argument, no external state mutation
export const format_word_label = ({
	word,
	prefix = '',
}: FormatWordOptions): string => {
	const cleaned_lemma = word.lemma.trim().toLowerCase()
	return prefix ? `${prefix}:${cleaned_lemma}` : cleaned_lemma
}
```

---

### 12. YAGNI & Minimal Surface Area

**You Aren't Gonna Need It**: Solve today's concrete requirement thoroughly and cleanly. Do not introduce speculative parameters, unused API routes, dead configuration options, or premature abstraction layers.

- **The Rule of Three for Shared Packages**: Implement features locally inside their consuming app (`apps/editor`, `apps/ontology`, etc.). Do not extract code into `packages/*` until at least 3 distinct consumers require identical functionality.
- **Lean Cloudflare Worker Bundles**: Every unused export, speculative handler, or oversized dependency adds cold-start latency and bundle size to edge workers. Keep endpoints minimal and focused.
- **Pragmatic AI Prompts**: Keep AI prompts in `apps/copilot` tailored directly to active tasks rather than building complex generic prompt framework abstractions.
- **Don't restate a dependency's own default**: If a wrapper's parameter default just re-declares what the underlying library already defaults to, and no caller ever overrides it, drop the parameter and let the library's default apply on its own. Confirm no call site overrides it before removing.

```typescript
// ❌ Avoid: Speculative over-generalized configuration flags
type FetchConceptOptions = {
	include_hypothetical_future_relations?: boolean
	experimental_caching_layer_v2?: boolean
	custom_unsupported_encoder?: (input: string) => unknown
}

// ✅ Preferred: Concrete, minimal surface area solving the active requirement
type FetchConceptOptions = {
	readonly concept_id: string
	readonly include_glosses?: boolean
}
```

```javascript
// ❌ Avoid: default merely restates Vite's own built-in default for server.host,
// and no app in the workspace ever overrides it
export function create_app_vite_config({ port, host = 'localhost', ...rest }) {
	return defineConfig({ server: { host, port, strictPort: true } })
}

// ✅ Preferred: omit it and let Vite's own default apply
export function create_app_vite_config({ port, ...rest }) {
	return defineConfig({ server: { port, strictPort: true } })
}
```

---

### 13. Scope `prose` to content; escape with `not-prose`

`@tailwindcss/typography`'s `prose` class exists to give raw, long-form content (descriptions, glosses, definitions, markdown-rendered text) sensible heading/paragraph/list rhythm without hand-tuning every element. It is **not** a general-purpose styling utility. Apply it only to an element that wraps genuine textual content — never to a layout wrapper, a card title row, or anything carrying flex/grid utilities or daisyUI structural classes (`card-title`, `card-actions`, `btn`, `navbar`, `modal-action`), since `prose`'s descendant selectors will override daisyUI component and layout styling on anything nested inside it. When a `prose` block must contain a daisyUI component or interactive element, add `not-prose` to that nested element to opt it back out.

```svelte
<!-- ❌ Avoid: "prose" applied to a layout/component region, not content -->
<section class="prose card-title max-w-none justify-between">
	<Header {concept} />
</section>

<!-- ✅ Preferred: layout on the wrapper, "prose" scoped to the text block only -->
<div class="card-title flex justify-between">
	<Header {concept} />
</div>

<section class="prose max-w-none">
	<Meaning {concept} />
</section>

<!-- ✅ A daisyUI component nested inside real content escapes via not-prose -->
<section class="prose max-w-none">
	<p>{concept.definition}</p>
	<button class="btn btn-sm not-prose">Show more</button>
</section>
```

---

### 14. SvelteKit data-loading boundaries

Keep `.svelte` component scripts limited to presentation and event wiring. Data fetching, response shaping, derived properties the UI needs, and permission-dependent display decisions belong in the appropriate `load` function or a `src/lib` data-layer module, never written inline in the component:

- **`+page.svelte` / `+layout.svelte`** — display only. Read already-shaped `data`, wire up events. No `fetch()` written directly in the component script — this holds regardless of what triggers the call (page load, a click, a keystroke) or where the request goes (our own backend or a third-party API); wrap it in a `src/lib` data-layer function the component calls instead. No response parsing, no deriving new properties from raw data, in the component either. The only valid exception is Philosophy #12's YAGNI: a genuinely disposable, single-use, one-line call that will never be touched again, where a wrapper module would be pure ceremony — not a case-by-case judgment call for anything that might be reused or grow.
- **`+page.ts` / `+layout.ts` (universal load)** — shapes data for the UI and may hold display-adjacent business logic. This is also the only place allowed to depend on browser-only context (e.g. `navigator.language`, `Intl.DateTimeFormat().resolvedOptions().timeZone`), since a universal load reruns once on the client right after SSR.
- **`+page.server.ts` / `+layout.server.ts`** — a narrow role: server-only session/auth checks and assembling the data a page needs by calling server modules. Not the home for reusable business logic.
- **`+server.ts` endpoints and `src/lib/server/**` modules** — canonical, call-site-independent business logic and data access. A decision like "can this user approve this change?" is computed once here and reused by both an endpoint's authorization check and the value it returns — never re-derived separately in a loader or a component.

```svelte
<!-- ❌ Avoid: fetch, response parsing, and a derived permission decision inline in the component -->
<script lang="ts">
	async function approve(change) {
		const res = await fetch(`/protected/changes/${change.id}/approve`, { method: 'POST' })
		const result = await res.json()
		if (res.ok) { /* ... */ }
	}
	function can_approve(change) {
		return !!change.suggested_by && !change.approved_by && data.can_add
	}
</script>

<!-- ✅ Preferred: the component only reads already-shaped data and calls a data-layer function -->
<script lang="ts">
	import { approve_change } from '#lib/changes.js'

	async function approve(change) {
		changes = changes.map(c => c.id === change.id ? await approve_change(change.id) : c)
	}
</script>

{#if change.can_approve}
	<button onclick={() => approve(change)}>Approve</button>
{/if}
```

Where the loading code lives is half of the boundary; what triggers it is the other half:

- **Data a page needs to render**, including anything tied to the URL, should come from the route's `load`. One batched call in the load beats one call per component: components that each fetch their own data on mount cost a request apiece on every page view.
- **Data a user action asks for** (a click, a selection, a keystroke) should be fetched in that event handler, or in a function binding's setter (`bind:value={() => value, set_value}`).
- **Never from `$effect`, `$derived` or a template expression.** Svelte reruns an effect whenever any state it read synchronously changes, including state read deep inside the functions it calls, so a load there can end up depending on state it never meant to and loop. This is how a request tracker that pushed onto a `$state` array from inside `@tabitha/api-client` once turned every fetching effect in sources into an infinite loop: one concept click sent thousands of requests to ontology and tripped its rate limit. `onMount` is acceptable only for browser-only state no load can see (e.g. a form restored from localStorage), since it runs once and tracks nothing.
- **Shared code that may run inside a reactive context** (an api-client, a tracker, a cache) should not write `$state` as a side effect. If it has to, wrap the write in `untrack()` so callers never depend on it.

`check_philosophies.ts` flags `await` and `.then(` inside an `$effect` block. It can't see an effect that calls a loading function without awaiting it, so the rule above carries more weight than the check.

```svelte
<!-- ❌ Avoid: each component loads its own data from an effect -->
<script lang="ts">
	let ontology_data = $state<OntologyResult | null>(null)
	$effect(() => {
		fetch_concept_ontology_data(data).then(result => ontology_data = result)
	})
</script>

<!-- ✅ Preferred: the route's load fetches once for the whole page; the component derives from it -->
<script lang="ts">
	const ontology_senses = get_ontology_senses()
	let ontology_data = $derived(ontology_senses.sense_of(data))
</script>
```

---

### 15. AI prompts live in separate Markdown files

A `system_instruction` handed to the shared `@tabitha/ai` client is an authored document, not incidental code, and should be read and edited like one. Keep it out of the `.ts` module as an inline template literal; instead put the prompt text in a sibling `.md` file and import it with Vite's `?raw` suffix. Markdown headings, bold, and code fences give the model (and the next person editing the prompt) unambiguous structure — hierarchy the model has to infer from indentation and ALL-CAPS labels in plain prose — and let a linter (`check:md`) catch malformed prompt documents the same as any other Markdown in the repo.

- **Scope**: this applies to the top-level `system_instruction` value passed to the AI client for a given call — not every string that happens to end up inside a prompt. A collection of small, per-item fragments tightly coupled to matching/config logic (e.g. a per-trigger note fragment keyed on a data object elsewhere in the codebase) is config data, not a standalone prompt document, and stays inline.
- **Dynamic content**: a prompt that needs runtime-computed values (a list pulled from another module, a value chosen by a conditional) still keeps its authored text in the `.md` file, with a `{{PLACEHOLDER}}` token substituted in afterward via `.replace('{{PLACEHOLDER}}', () => value)` — the function form avoids `String.replace`'s special handling of `$`-patterns in the replacement text, which a callback value could otherwise contain unexpectedly.
- **Literal output markers**: if the prompt instructs the model to reproduce an exact literal string (a section header, a status marker), wrap it in backticks or a fenced code block rather than plain prose, so it reads unambiguously as "text to copy," not as a description of behavior.

```ts
// ❌ Avoid: the prompt is authored inline, as a plain-prose template literal
const system_instruction = `You are an expert reviewer.
Follow these rules: ...`

// ✅ Preferred: the prompt is a Markdown document, imported as raw text
import system_instruction from './review_prompt.md?raw'
```

---

## 🧭 Monorepo Architecture & Package Boundaries

1. **Applications (`apps/*`)**:
   - `editor` (:1337) — Translation workbench, clause parser, and rule processing.
   - `ontology` (:3056) — Core linguistic knowledge base, concepts, and D1 SQLite.
   - `sources` (:1947) — Hebrew/Greek source texts, semantic trees, and verse encodings.
   - `targets` (:1382) — Target language lexicon, inflection engine, and forms.
   - `copilot` (:9000) — AI translation guidance, routed through `@tabitha/ai` and the Cloudflare AI Gateway.
   - `www` (:1455) — Public-facing informational site.
   - `generator` (:1966) — Plain Cloudflare Worker, not SvelteKit: generates verse text with TBTA's engine compiled to WebAssembly. Sources reaches it through a service binding ([ADR 0026](docs/decisions/0026-generation-engine-built-in-tbta-ci.md)).
   - `survey` (:1086) — Link-only blinded A/B reviews with stored scores, in its own D1 owned by migrations. Surveys are published by `bun run publish` with the publisher's own wrangler login, not through the app ([ADR 0024](docs/decisions/0024-survey-app.md)).
   - `scheduler` (no port) — Cron-only plain Cloudflare Worker, not SvelteKit: triggers each app's scheduled work through a service binding. A `scheduled` export in a SvelteKit app's `hooks.server.ts` is never called, so recurring work goes behind an app endpoint that `scheduler` calls ([ADR 0018](docs/decisions/0018-scheduled-work-via-scheduler-worker.md)). See CONTRIBUTING.md's "How to Add a New App" before adding another app.

2. **Shared Packages (`packages/*`)**:
   - `@tabitha/types` — Universal TypeScript interfaces. Type definitions only: no runtime values or functions, and no runtime dependencies. Lookup data and helpers go in `@tabitha/domain`.
     - **Boundary rule**: a type belongs here if it crosses an app boundary — either it is actually imported by 2+ apps, or it is the shape of data one app sends to or receives from another app's API (even with a single consumer today). API/DB contract types get this lower two-party bar because duplicating them risks silent runtime drift, not just repeated code, so the Rule of Three (§12) does not apply to them.
     - Everything else — route params, UI-only view models, internal helper shapes — stays local to the app, defined in an explicit module (e.g. `src/lib/types.ts`) that `import type`s from `@tabitha/types` where needed.
     - Do not declare domain types as ambient globals (`declare global { type X = ... }`) outside of SvelteKit's own generated `app.d.ts`. Ambient types hide where a type comes from and make accidental duplicates easy to introduce.
   - `@tabitha/domain` — Shared domain data and the helpers that read it: the source-text and target-project registries (`SOURCE_TEXTS`, `TARGET_PROJECTS`), each text's primary ids and groupings, Bible books and USFM codes, target audiences, TBTA's syntactic category numbers, reference parsing and ordering, and the regex patterns shared across apps. A type derived from one of these values (`SourceText`, `TargetProject`) lives beside it here, not in `@tabitha/types`.
   - `@tabitha/ui` — Reusable Svelte 5 components styled with daisyUI 5.
   - `@tabitha/api-client` — Typed HTTP client for inter-service communication. Server-side calls to a sibling app go through a service binding that the app registers in `hooks.server.ts` with `use_service_bindings` ([ADR 0023](docs/decisions/0023-cross-app-calls-via-service-bindings.md)).
   - `@tabitha/cors` — Shared CORS middleware for Worker request handlers.
   - `@tabitha/noindex` — `X-Robots-Tag: noindex` SvelteKit handle for the tool and API apps; `apps/www` stays indexable.
   - `@tabitha/complex-terms` — Reads the how-to Google Sheet into `Complex_Terms` rows (sheet parsing plus the table's SQL), used by `apps/ontology`'s scheduled sync. It was extracted for two writers of the same table; the second, `tools/databases`' Ontology migration, went away when the live Ontology D1 became the source of truth ([ADR 0025](docs/decisions/0025-ontology-d1-single-source-of-truth.md)), so it now has one consumer.
   - `@tabitha/rate-limit` — Workers-native rate limiting for public read APIs, as a SvelteKit handle.
   - `@tabitha/usage` — Anonymous feature-usage events written to Workers Analytics Engine.
   - `@tabitha/ai` — Shared LLM client (`generate_json`, `generate_text`) routing every app's AI calls through the Cloudflare AI Gateway to Vertex AI.
   - `@tabitha/vite-config` — Shared Vite, SvelteKit, Vitest, and Playwright configurations.
   - `@tabitha/eslint-config` — ESLint flat configurations.
   - `@tabitha/tsconfig` — Base TypeScript compiler configurations.
   - `@tabitha/auth` — `DB_Auth`'s schema (D1 migrations), the Better Auth configuration, and the per-app permission lookup, for every app that signs in against the shared Auth database ([ADR 0027](docs/decisions/0027-shared-auth-db-via-tabitha-auth.md)).
   - `@tabitha/d1` — `with_timeout` wrapper for D1 bindings and sessions, so a stuck query fails instead of hanging the request, and a read that fails with a transient error is retried.
   - `@tabitha/service-worker` — Shared service worker (`register_service_worker`) for the apps that work offline.

3. **Dependency Direction**:
   - `apps/*` ➔ `packages/*` (Allowed)
   - `packages/*` ➔ `apps/*` (Not allowed)
   - Within a single app, `src/routes/**` ➔ `src/lib/**` (Allowed)
   - Within a single app, `src/lib/**` ➔ `src/routes/**` (Not allowed)
   - No circular dependencies between workspace packages.

### App-internal lib/routes boundary

`src/lib/**` is an app's shared, reusable layer; `src/routes/**` is page- and endpoint-specific and depends on lib, never the reverse. A type or helper needed by both a route and a `src/lib` module belongs in `src/lib` (e.g. `src/lib/types.ts`) -- never defined inside a route and reached into from `src/lib` via a relative import.

```typescript
// ❌ Avoid: a src/lib module reaching into src/routes for a type
import type { AnalysisResult } from '../../routes/analyze/types'

// ✅ Preferred: the type lives in src/lib; the route imports it from there too
import type { AnalysisResult } from '#lib/types.js'
```

### Cross-package relative imports

Import another workspace package (`apps/*`, `packages/*`, `tools/*`, `scripts`) by its package
name, never by a relative path that reaches into its internal file layout. A relative path across
a package boundary breaks silently if that package ever reorganizes its files, and forces a
reader to count directory hops instead of recognizing "this comes from another package" at a
glance -- which is exactly what the package name already signals everywhere else in this repo.

This rule is about imports that cross a package boundary. Within a package, import from the same
folder with `./x` and everything else through the package's alias (`#lib/…`), never `../`.
`bun run check:package-boundaries` (`scripts/audits/check_relative_package_imports.ts`) resolves
every `../` import to its actual target and only flags the ones that land outside the importing
file's own package, so a `../` inside a package passes it.

```typescript
// ❌ Avoid: scripts/ reaching directly into another package's internal file layout
import { PORTS } from '../../packages/vite-config/ports.js'

// ✅ Preferred: import the package by name (add it as a real dependency if it isn't one yet)
import { PORTS } from '@tabitha/vite-config/ports'
```

---

## 🔐 Reserve Secret Storage for Genuinely Sensitive Values

Repo-wide convention: secret-style storage should hold only genuinely sensitive values. Secrets
are write-only -- nobody, not even repo/org admins, can ever read one back once set -- so
storing non-sensitive config there costs auditability for nothing. Two applications in this
monorepo:

- **GitHub Actions**: secrets (`secrets.NAME`) are for real credentials (API tokens, etc.).
  Everything else (account IDs, region names, feature flags) belongs in a repository
  **variable** instead (`vars.NAME`, managed via Settings → Secrets and variables → Actions →
  Variables, or `gh variable set`).
- **Local env files**: a workspace package's committed `.env` should declare every var it
  needs, holding whatever value is actually correct for production and preview -- both are
  built from `.env` alone, since `.env.local` is gitignored and never present outside a
  developer's own machine. That's a real value for most vars (an API host, a redirect URL), but
  it can just as validly be an intentionally blank/off value when that's genuinely what
  production wants too (a dev-only toggle that should stay disabled everywhere it's actually
  deployed). Genuinely sensitive values are the one case where blank in `.env` is mandatory
  regardless of what "correct for prod" would otherwise be -- the real value is never committed
  anywhere in the repo; it lives only in `.env.local` locally and in the deployment's own
  secret store remotely. `.env.local` itself is exclusively a local-dev override layer on top
  of `.env`, in whichever direction local dev needs -- filling in a secret or widening a
  permission the same way `.env` left blank, or forcing something to blank/off that `.env`
  populated for production. Vite (the SvelteKit apps), Wrangler (`apps/scheduler`'s `wrangler dev`), and
  Bun (`tools/*`, `scripts/*`) all natively load `.env` then `.env.local` on top of it, so either
  direction works with no extra tooling. Unlike Vite, a plain Worker's `.env` is never baked into
  its deployed bundle -- production values come from `wrangler.jsonc` `vars` and `wrangler secret put`.

  This `.env`/`.env.local` split is a repo convention layered on top of SvelteKit's own env
  system, which is a separate, orthogonal 2×2: static (frozen into the bundle at build/dev-server
  start) vs. dynamic (read when the app starts), crossed with public (safe for client code) vs.
  private (server-only). Each app declares every var it reads in `src/env.ts`
  ([`defineEnvVars`](https://svelte.dev/docs/kit/environment-variables), with `public: true`
  and/or `static: true`) and imports it from `$app/env/public` or `$app/env/private`. This
  monorepo mostly uses static vars, but a handful of server-only values consumed inside request
  handlers -- the AI Gateway token (`AI_GATEWAY_TOKEN`), Vertex project/location, the Aquifer and
  api.bible keys, and the scheduler token -- are dynamic, with an `optional` schema so an unset
  one reads as `''` instead of stopping the app from starting. Nothing yet needs a public dynamic
  var. Which of the two (public vs. private) to use is about client-bundle exposure only, and is
  unrelated to whether a given var happens to be blank or populated in `.env` -- a var can be
  public and blank (e.g. `PUBLIC_CORS_ALLOW_LOCALHOST`, whose correct production value genuinely
  is "off"), or private and populated (e.g. `GOOGLE_OAUTH_CLIENT_ID`, non-sensitive but
  server-only, holding a real value in production).

Either way, a developer should be able to tell at a glance -- from the checked-in file alone,
without needing to open a vault -- which values are actually sensitive. Every committed `.env`
follows the same two-tier skeleton, ordered from most open to most private:

```env
# ══════════════════════════════════════════════════════════════════════════
# OPEN CONFIG
# Real values, safe to commit. May be public (client-exposed) or private
# (server-only) -- see the $app/env/... tag on each line for which SvelteKit
# module to import it from. Cloudflare: belongs in wrangler.jsonc's `vars`
# block for real deployments, not a `wrangler secret`.
# ══════════════════════════════════════════════════════════════════════════

# $app/env/public (static) -- <why this is safe to expose to the client>
PUBLIC_SOME_HOST=https://example.tabitha.bible

# ══════════════════════════════════════════════════════════════════════════
# SECRETS
# Left blank here; real values live only in .env.local (gitignored) or the
# deployment's own secret store. Still tagged with the SvelteKit module
# they're read through. Cloudflare: set via `wrangler secret put <NAME>`
# (or the dashboard), never in wrangler.jsonc `vars` --
# scripts/audits/check_cloudflare.ts enforces this.
# ══════════════════════════════════════════════════════════════════════════

# $app/env/private (static) -- <where to obtain this credential>
SOME_SECRET=
```

`OPEN CONFIG` holds every var with a real, safe-to-commit value -- public or private, static or
dynamic, doesn't matter, since public/private is purely about client-bundle exposure (see above)
and has nothing to do with sensitivity. `SECRETS` holds everything left blank in `.env` and
filled only in `.env.local` or the deployment's own secret store. Each var gets a one-line
comment: for `OPEN CONFIG`, the `$app/env/...` module it's read through (marked `(static)` when
it's a static var) plus (when not obvious) why
that value is correct; for `SECRETS`, the module plus a link to where a developer obtains their
own credential. `tools/*` scripts (Bun, not SvelteKit) use the same two-tier shape but skip the
`$app/env/...` tags, since they read `process.env` directly. See `apps/ontology/.env` for a
populated real-world example spanning both tiers and all three kinds of var it uses.

---

## 🖥️ Writing Cross-Platform Scripts & Tools

`scripts/*` and `tools/*` run directly on a developer's own machine (Bun on the shell, not inside
a Cloudflare Worker), so unlike `apps/*` -- which ship to Workers, an OS-agnostic runtime -- these
are the only parts of the codebase actually exposed to OS differences. The team includes Windows
developers, so code here should not assume a POSIX-only environment. Known failure shapes:

- **`Glob` patterns spanning multiple path segments.** `new Glob('dir/pattern').scanSync('.')`
  bakes the directory into the pattern; Bun then returns the traversed-directory portion of a
  match using the OS-native separator (backslash on Windows), even though the pattern used a
  forward slash. Scan from the directory instead (`new Glob('pattern').scanSync('dir')`) and
  reconstruct the path manually -- the match then stays a bare filename, sidestepping the issue
  entirely. See `resolve_dated_file.ts` for the established safe shape.
- **POSIX-only shell syntax in `execSync`/`execFileSync`.** A command string built with pipes,
  `&&`, or `;` won't parse under `cmd.exe`, `execSync`'s default shell on Windows (see
  [ADR 0011](docs/decisions/0011-windows-db-load-node-fallback.md) for the migration-intake fix).
  Build the input in JS and pass it via the `input` option, or invoke the target binary directly
  without shell chaining.

- **`bun:sqlite` handles closed with a bare `.close()`.** The default is `sqlite3_close_v2`, which
  only releases the connection once every statement (including the ones `.query()` caches) is
  finalized *or garbage collected*. That deferred release is prompt enough on macOS/Linux to look
  like it worked while still holding a Windows file lock, so deleting the file (or its containing
  directory) fails with `EBUSY`. Use **`.close(true)`**, which finalizes everything and releases
  immediately.

A further pattern to avoid on the same grounds: hardcoded POSIX-only absolute paths (`/tmp/...`,
`/var/...`) -- use `os.tmpdir()` or a path relative to the project instead.

`scripts/audits/check_cross_platform.ts` (`bun run check:cross-platform`, part of `check:audits`
and CI's advisory `security_compliance` stage) heuristically flags all of these. It's pattern-matching
against known bug shapes, not an actual Windows run -- it complements `windows_dx_smoke` (`ci.yml`),
the one CI job that runs on `windows-latest`, rather than replacing it as the real ground truth.

---

## 🔁 Git Workflow for AI Agents

An AI agent working in this repo should make the requested code changes and stop there -- it
should not run `git add`, `git commit`, or `git push` on its own initiative mid-task. The
developer reviews the diff and stages changes themselves (sometimes mid-session, outside any
visible tool call, so `git status` already showing staged files is expected, not a bug to
investigate). Once the developer signals review is complete (e.g. "go for it", "my review is
complete"), that single signal should be treated as authorizing both `git commit` and `git push`
together -- a separate, distinct confirmation for the push step should not be required once
review-complete has been signaled.

### Worktree naming

Agent worktrees live at `.claude/worktrees/<name>`. A worktree name should never start with
`copilot-` or `agents-`: VS Code's Git extension treats folders with those prefixes as GitHub
Copilot's own worktrees and hides them from the Source Control panel while the parent repo is open
(`isCopilotWorktreeFolder` in `microsoft/vscode`'s `extensions/git/src/util.ts`). That's an easy
trap here, since `apps/copilot` makes `copilot-<feature>` a natural name. Put the scope later
instead (`fix-copilot-brief-sections`). A `PreToolUse` hook in `.claude/settings.json` rejects
these prefixes when Claude Code's `EnterWorktree` tool creates a worktree, and when a shell command
runs `git worktree add` or `git worktree move`.

---

## ⚡ 1-Command Verification Gate

Before submitting any code changes, ensure the entire repository passes the standard verification gate:

```bash
bun run precommit
# Runs: bun run check && bun run check:lint && bun run test && bun run build
```
