# Sources API & Explorer

- **Live URL**: [https://sources.tabitha.bible](https://sources.tabitha.bible)
- **Local Dev URL**: [http://localhost:1947](http://localhost:1947) (Port `1947`)

---

## 🔌 API

In every request and response, `id_secondary` and `id_tertiary` (chapter and verse) are JSON numbers, e.g. `{ "type": "Bible", "id_primary": "Acts", "id_secondary": 10, "id_tertiary": 9 }`. A path segment that isn't a whole number, such as `/Bible/Acts/ten`, returns 404.

### 1. Hierarchical Navigation APIs

- `GET /` — Returns list of available source types (e.g. `["Bible"]`).
- `GET /[type]` — Returns primary IDs (books) for a given type (e.g. `/Bible`).
- `GET /[type]/[id_primary]` — Returns secondary IDs (chapters) for a primary ID (e.g. `/Bible/Acts`).
- `GET /[type]/[id_primary]/[id_secondary]` — Returns tertiary IDs (verses) for a secondary ID (e.g. `/Bible/Acts/10`).
- `GET /[type]/[id_primary]/[id_secondary]/[id_tertiary]` — Returns full source data and parsed semantic encoding for a verse (e.g. `/Bible/Acts/10/9`).

### 2. Simplified Encoding API

- `GET /[type]/[id_primary]/[id_secondary]/[id_tertiary]/simple-json` — Returns simplified, flattened JSON for a verse's semantic encoding.
  - **Query Params:** `glosses` (`true` | `false`) — Includes concept glosses from Ontology API.
  - **Example:** `/Bible/Acts/10/9/simple-json?glosses=true`

### 3. Search

- `GET /search?q={query}` — If the query names a reference (e.g. `Acts 10:9`), redirects (`303`) to the canonical resource path. Otherwise renders a page of Bible verses whose Phase 1 encoding contains every word in the query (whole words, any order; quote a run of words to require it as an exact phrase).

### 4. Encoding Analysis & Parsing APIs

- `GET /analyze?text={encoding}` — Analyzes raw text using the Editor API analyzer and resolves feature codes against the database.
- `GET /raw-to-json?raw_encoding={encoding}&simple={true|false}&project={project}` — Converts raw TBTA semantic or target encoding into JSON.

### 5. Lookups & Status APIs

- `GET /lookup/features?category={category}` — Returns grammatical features, feature codes, values, and examples.
- `GET /lookup/status/[type]` — Returns translation/completion status for every book of a given type.
- `GET /lookup/status/[type]/[id_primary]` — Returns translation/completion status for an entire book.
- `POST /lookup/status` — Batch lookup for verse statuses. Expects a JSON array of reference objects `[{ type, id_primary, id_secondary, id_tertiary }]`.
  - **Returns:** one result per reference, in the order they were sent — `[{ reference, status }]`.
  - `status` is workflow status (`Not Started`, `Initial Analysis in Progress`, `Initial Analysis Complete`, `Final Review in Progress`, `Ready to Translate`), from the team's own tracking. It is **not** a reliable indicator of whether a verse has a semantic encoding — use `/lookup/encoded` for that.
- `POST /lookup/encoded` — Batch lookup for whether each verse actually holds a semantic encoding. Same request shape as `/lookup/status`.
  - **Returns:** one result per reference, in the order they were sent — `[{ reference, has_encoding }]`.
  - This is a separate endpoint from `/lookup/status`, not an extra field on it, because the two are populated by independent migrations that never consult each other: `semantic_encoding` comes from the TBTA export, `status` from the encoding team's Kanboard board, which tracks their own workflow phases. A verse's status is not a stand-in for whether its encoding exists.

### 6. Scheduled Examples Update

The [`scheduler`](../scheduler/README.md) Worker's cron calls `POST /scheduled/examples` every 15 minutes through a service binding ([ADR 0018](../../docs/decisions/0018-scheduled-work-via-scheduler-worker.md)). The endpoint only accepts the shared `SCHEDULER_TOKEN`. Production gets the token at the release (#360), after `examples:copy` has marked every verse; until then the endpoint refuses every call. Previews must never have it: their `ONTOLOGY` binding reaches the production Ontology, which would then take counts from a Preview's databases.

- **What a run does** (`src/lib/exhaustive_examples/run_update.ts`): it rebuilds the `Exhaustive_Examples` of up to 750 verses whose `examples_rules_version` is NULL (edited since) or differs from the Ontology's `ComplexConceptInsertionRulesVersion` (new rules). It generates each verse's complex version through the generator's `/generate/batch`, 50 verses a call. If the generator applies other rules than the Ontology names, the run fails before writing anything.
- **A verse at a time:** its examples and its new `examples_rules_version` are written in one D1 batch, and the mark only applies while the verse still has the encoding the examples were built from. A verse edited during the run stays out of date for the next run.
- **A verse the generator can't run** gets examples from its own encoding, without the explicated complex concepts, and is marked current. Each is logged with `console.error`, so Workers Issues alerts. A failure of the generator itself fails the run instead.
- **Versions:** the run that rebuilds a text's last out-of-date verse raises that text's patch version, so a full rebuild is one new download. Once no text has any left, it sends each concept's count across all three texts to the Ontology's `POST /scheduled/occurrences`, which replaces `Concepts.occurrences`.
- **Testing locally:** set the same `SCHEDULER_TOKEN` in `apps/sources/.env.local` and `apps/ontology/.env.local`, run the generator, ontology and sources (`bun run dev`), then:

  ```bash
  curl -X POST -H "Authorization: Bearer $SCHEDULER_TOKEN" -H "Content-Type: application/json" http://localhost:1947/scheduled/examples
  ```

---

## 💻 Local Development

From the **monorepo root**:

```bash
# Run Sources dev server only
bun run dev:sources

# Or run all apps concurrently, the generator included
bun run dev
```

Text generation on the verse and edit pages calls the generator Worker through a service binding, locally too, so `dev:sources` alone can't generate. Start the generator beside it with `bun run dev:generator`, or use `bun run dev`.

Or from within `apps/sources`:

```bash
bun run dev
```

### Sign-in and the edit page

The edit page is at `/protected/edit/<type>/<book>/<chapter>/<verse>` and needs a signed-in user with Sources' `PROTECTED_ACCESS`. Its old URL, `/<type>/<book>/<chapter>/<verse>/edit`, redirects there. Everything else, the verse pages and every API included, stays public. Sign-in is [Better Auth](https://www.better-auth.com/) with Google, against the `DB_Auth` database Ontology also uses, through [`@tabitha/auth`](../../packages/auth/) ([ADR 0027](../../docs/decisions/0027-shared-auth-db-via-tabitha-auth.md)). Signing in to Sources or Ontology signs in to both: they share one Google client, one `BETTER_AUTH_SECRET` and one session cookie on `tabitha.bible`. Permissions stay per app. Locally it works the same way: every app shares one local `DB_Auth`, so grant yourself access once after signing in:

```bash
bun run db:grant your.email@example.com
```

Sources' permissions are `PROTECTED_ACCESS` (reach the edit page) and `UPDATE_SOURCE`, which nothing checks yet.

---

## ✅ Testing & Verification

For unified monorepo testing, linting, and build verification commands, see [CONTRIBUTING.md](../../CONTRIBUTING.md) or run `bun run precommit`.
