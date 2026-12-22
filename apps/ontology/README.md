# Ontology Web App

- **Live URL**: [https://ontology.tabitha.bible](https://ontology.tabitha.bible)
- **Local Dev URL**: [http://localhost:3056](http://localhost:3056) (Port `3056`, `strictPort: true` for OAuth redirects)

---

## 🔌 API

### 1. Concept Search API

- `GET /search?q={query}` — Searches ontology concepts by stem, gloss, or category.
  - **Query Params:**
    - `q` (`string`, required) — Search term.
    - `scope` (`stems` | `glosses` | `all`, optional, default `stems`) — Search scope.
    - `category` (`string`, optional) — Filter by grammatical category.
  - **Example:** `/search?q=love&scope=all`
- `POST /search` — Searches stems for many terms in one request, for callers checking a whole passage.
  - **Body:** `{ "terms": string[] }` (at most 1000). Terms match stems exactly, case-insensitive, with no wildcards or senses.
  - **Response:** each requested term mapped to its concepts, e.g. `{ "love": [...] }`.

### 2. Simplification Hints API

- `GET /simplification_hints?complex_term={term}` — Retrieves simplification hints for complex terms.
  - **Query Params:**
    - `complex_term` (`string`, required) — Complex term to query.
    - `category` (`string`, optional) — Grammatical category.
  - **Example:** `/simplification_hints?complex_term=disciple`
  - **Response:** each hint's `ontology_status` and `level` come from its concept: `in ontology` at the concept's level, or `not used` at level `-1` when the term isn't in the Ontology.

### 3. Concept Usage Examples API

- `GET /examples?concept={concept}&part_of_speech={pos}` — Retrieves usage examples for an ontology concept along with current translation status.
  - **Query Params:**
    - `concept` (`string`, required) — Concept stem-sense identifier.
    - `part_of_speech` (`string`, required) — Part of speech (e.g. `Noun`, `Verb`).
    - `source` (`string`, optional) — Source reference filter.
  - **Example:** `/examples?concept=love-B&part_of_speech=Noun`

---

## 💻 Local Development & Setup

### 1. Configure Local Auth

`apps/ontology/.env.local` is created by the monorepo's onboarding step (`bun run setup`, from the root), including a generated dev `BETTER_AUTH_SECRET`. It also seeds `GOOGLE_OAUTH_CLIENT_ID` with the team's *dev* Web client from the verified Google project ([Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients)), never production's client from `.env`. Fill in that client's `GOOGLE_OAUTH_CLIENT_SECRET` there. The client, "TaBiThA (dev)", is shared by every app that signs in, and has each app's callback as an authorized redirect URI: `http://localhost:3056/auth/callback/google` for Ontology and `http://localhost:1947/auth/callback/google` for Sources ([ADR 0027](../../docs/decisions/0027-shared-auth-db-via-tabitha-auth.md)). `bun run doctor` (and `bun run dev`, at startup) warns if the ID is blank or production's.

Keeping the dev client working:

- The ID is committed in `scripts/dx/setup_env.ts` (`dev_defaults`); the client and its secret live in the verified Google project, and the secret is shared by hand.
- Keep the authorized redirect URIs in sync with each app's dev port (`PORTS` in `@tabitha/vite-config`). Changing the port breaks local sign-in for everyone until the client is updated.
- Google deletes OAuth clients unused for 6 months (restorable for 30 days). If the client is ever recreated, update `dev_defaults`; `setup:env` keeps an existing non-production value, so each developer must also replace the old ID in their `.env.local`.

(If `.env.local` doesn't exist yet, or is missing a var after pulling a `.env` template change, run `bun run setup:env` from the root to (re)generate it.)

Sign-in is [Better Auth](https://www.better-auth.com/), with sessions stored in `DB_Auth` ([ADR 0021](../../docs/decisions/0021-better-auth-sessions-in-d1.md)). `DB_Auth`'s whole schema (permission tables and Better Auth's) comes from D1 migrations in [`@tabitha/auth`](../../packages/auth/migrations/) ([ADR 0027](../../docs/decisions/0027-shared-auth-db-via-tabitha-auth.md)); `bun run db:load:ontology` builds the local database from them. A new migration reaches production with `bunx wrangler d1 migrations apply DB_Auth --remote`, run from this folder before the code that needs it merges.

### 2. Running Locally

From the **monorepo root**:

```bash
# Run Ontology dev server only
bun run dev:ontology

# Or run all apps concurrently
bun run dev
```

Or from within `apps/ontology`:

```bash
bun run dev
```

### 3. Loading Local Database

To load the local D1 SQLite database dump into Miniflare state:

```bash
bun run db:load:ontology
```

For complete database tooling and snapshots documentation, see [tools/databases/README.md](../../tools/databases/README.md).

### 4. How-To Entries and the Scheduled Sync

How-to entries (the `Complex_Terms` table) suggest how to express a term, often one that isn't in the Ontology. They're edited in the app: from the how-to table on a concept card, or at `/protected/how_to/create` for a new term. An edit by someone with `UPDATE_CONCEPT` applies straight away; anyone else's waits at `/protected/how_to/changes` until someone with `UPDATE_CONCEPT` approves it. Every edit is recorded in `How_To_Changes`, separate from the concept history, and doesn't change the Ontology version.

- **Scheduled**: the separate [`scheduler`](../scheduler/README.md) Worker's cron calls `POST /scheduled/sync` through a service binding, which updates the semantic search index (section 5). The endpoint only accepts the shared `SCHEDULER_TOKEN`. This app can't hold the cron itself, because SvelteKit's Cloudflare adapter never calls a `scheduled` export ([ADR 0018](../../docs/decisions/0018-scheduled-work-via-scheduler-worker.md)).
- **Occurrences**: Sources' scheduled examples update ([apps/sources/README.md](../sources/README.md), section 6) calls `POST /scheduled/occurrences` with the same token once every verse's examples are current. Its body is `{ occurrences: [{ stem, sense, part_of_speech, occurrences }] }`, counted across all three source texts. The endpoint sets each listed concept's `Concepts.occurrences` and every other concept's to 0, in one batch. It doesn't change the Ontology version.
- **Testing the scheduled sync locally**: with `SCHEDULER_TOKEN` set in `apps/ontology/.env.local` and `bun run dev:ontology` running:

  ```bash
  curl -X POST -H "Authorization: Bearer $SCHEDULER_TOKEN" -H "Content-Type: application/json" http://localhost:3056/scheduled/sync
  ```

  Locally, the embedding sync can't reach Vectorize (see section 5).

### 5. Semantic Search Index

The **Semantic Search** scope finds related concepts by comparing embeddings (vectors describing each concept's meaning) stored in a Cloudflare Vectorize index, `ontology-concepts`, bound as `VECTORIZE_Concepts`. See [ADR 0016](../../docs/decisions/0016-semantic-search-via-vectorize-embeddings.md) for why.

The index holds derived data only. It is rebuilt from D1 by the 12-hour scheduled sync, so it never needs a manual rebuild. Each run re-embeds only concepts whose gloss or how-to entries changed, so an edit can take up to 12 hours to reach semantic search.

- **One-time setup** (per Cloudflare account; production and preview share the index). Create the index before the first deploy that binds it, or the deploy fails:

  ```bash
  cd apps/ontology && bunx wrangler vectorize create ontology-concepts --dimensions=768 --metric=cosine
  ```

  The dimensions must match `EMBEDDING_DIMENSIONS` in `@tabitha/ai`. The next scheduled sync then fills the index from scratch, which takes about 3,800 embedding calls (run it by hand to skip the wait; see [`apps/scheduler/README.md`](../scheduler/README.md)). Deleting and recreating the index (for example, after changing the dimensions) just triggers another full fill.

- **Before the first fill**, confirm the AI Gateway serves embeddings:

  ```bash
  cd tools/gateway && bun run verify:embedding
  ```

- **Local development**: Vectorize has no local simulation, so a semantic search locally shows only the normal stem results and logs an error that the binding "needs to be run remotely". That's expected.

---

## ✅ Testing & Verification

For unified monorepo testing, linting, and build verification commands, see [CONTRIBUTING.md](../../CONTRIBUTING.md) or run `bun run precommit`.
