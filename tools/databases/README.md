# TaBiThA Databases (`@tabitha/databases`)

This package contains the TBTA-to-TaBiThA ETL migration engine, reference datasets, and canonical SQL snapshot dumps for the TaBiThA translation platform.

---

## 🗄️ Managed Databases

| Database | Primary App | Description |
| :--- | :--- | :--- |
| **Ontology** | `apps/ontology` | Concepts, stems, glosses, grammatical categories, complexity hints, pending changes, and feature definitions ([ADR 0029](../../docs/decisions/0029-feature-definitions-in-the-ontology.md)). The live D1 is the source of truth; this pipeline only imports TBTA's complex concept rules ([ADR 0025](../../docs/decisions/0025-ontology-d1-single-source-of-truth.md)) |
| **Sources** | `apps/sources` | One database per source text (`Sources_<text>`, per `SOURCE_TEXTS`: Bible, GrammarIntroduction, CommunityDevelopmentTexts), each with its verse records and semantic encodings ([ADR 0028](../../docs/decisions/0028-per-text-sources-databases.md)). The live D1 databases are the source of truth, edited on the Sources website; this pipeline no longer builds them ([ADR 0030](../../docs/decisions/0030-sources-d1-source-of-truth.md)) |
| **Targets** | `apps/targets` | Target language grammars, lexical entries, translation texts, and inflectional forms |
| **Auth** | `apps/ontology` | User profiles, permissions, and OAuth credentials |

---

## 📦 Package Contents

- **`raw/`**: Dated legacy TBTA SQLite exports and per-project TaBiThA outputs -- the ETL pipeline's inputs and intermediate artifacts.
- **`snapshots/`**: Point-in-time SQL snapshot dumps used to seed local and production D1 databases.
- **`migrations/`**: Bun/TypeScript ETL scripts that ingest legacy TBTA SQLite databases and transform them into normalized TaBiThA SQLite schemas.
- **`data/`**: Linguistic data assets feeding the migration pipelines:
  - `data/ideal_texts/`: Reference translation documents (`.docx`, `.SFM`) for target languages (Indonesian, Swahili, etc.).
  - `data/inflections/`: Inflection transformation scripts, source rules, and generated CSV tables.

`raw/` and `snapshots/` are gitignored -- their actual file contents live in the `db-migration-data` Cloudflare R2 bucket, not in git (see "R2-Backed File Storage" below). `manifest.json` (which *is* committed) tracks which dated files currently exist.

---

## ☁️ R2-Backed File Storage (`raw/` & `snapshots/`)

These directories used to be tracked in Git LFS. They now live in the public `db-migration-data` R2 bucket instead, fetched on demand via `tools/databases/migrations/r2_sync.ts`:

```bash
cd tools/databases
bun run r2:pull              # fetch everything listed in manifest.json (raw/ + snapshots/)
bun run r2:pull -- raw       # fetch only raw/ (needed before running an ETL migration)
bun run r2:pull -- snapshots # fetch only snapshots/ (what bun run db:load actually needs)
```

Reads are anonymous HTTPS GETs against the bucket's public `r2.dev` URL -- no Cloudflare credentials needed, and this is what CI and `bun run db:load` (at the repo root) already do automatically. Already-present local files are never re-fetched.

After an ETL migration run produces new dated files in `raw/`/`snapshots/`, publish them:

```bash
cd tools/databases
bun run r2:push   # lists every local file not yet in manifest.json, asks, uploads them, and updates the manifest
bun run r2:prune  # drops stale dated versions from manifest.json, keeping the latest 2 per database
bun run r2:delete # once that's merged: lists what main's manifest.json stopped listing, asks, deletes it from R2
```

Pruning takes two steps because CI and `bun run db:load` download every snapshot in `manifest.json`: deleting a file that `main` still lists breaks both. A branch that started before the merge has the same problem until it merges `main`. Delete your own local copies of the pruned files too, or the next `r2:push` offers to upload them again. When a database family is replaced by another (`Targets_<date>` became `Targets_<project>_<date>`), take its files out of `manifest.json` by hand, since `r2:prune` always keeps the latest 2.

The bucket is public and TBTA reads from it, so check `r2:push`'s list before answering: a leftover file in `raw/` or `snapshots/` would be published too. Delete it locally and run `r2:push` again. Outside a terminal, `r2:push -- --yes` uploads without asking.

The Ontology snapshot is the exception: `manifest.json`'s `pinned_snapshots.DB_Ontology` names the one `db:load` uses. The pin is a test fixture, not a mirror of production: it's a smaller file derived from the nightly backup's full copy, with 10 examples per concept and source instead of all 677,839 (`Concepts.occurrences` keeps the full counts). To move local dev and CI to newer Ontology data, run `bun run fixture:ontology <version>` (for example `4-6-7`, one of the last 90 days' versions), upload the result with `bun run r2:push snapshots`, and move the pin in the same PR. It reads the private bucket, so it needs the same Cloudflare access as `r2:push`, and it empties the change tables, because the fixture is public. `r2:prune` never removes fixtures, since only dated files are pruned.

The nightly backup (`migrations/backup/index.ts`) writes two files for each version of the Ontology and the three Sources databases. `<name>_<version>.tabitha.sqlite` goes to the public `db-backups` bucket, where the apps' `/downloads` pages list it; it leaves out the change tables. `<name>_<version>.tabitha.sqlite.sql.gz` goes to the private `db-backups-private` bucket and has every table. To restore from a full copy, download it with `bunx wrangler r2 object get db-backups-private/<file> --file <file> --remote`, then `gunzip` it. Local dev and CI load neither: for Sources they use the last migration run's dated snapshots in `manifest.json`, until each database gets a pinned fixture ([ADR 0030](../../docs/decisions/0030-sources-d1-source-of-truth.md)).

`r2:push` and `r2:delete` shell out to `wrangler`, so they need a Cloudflare API token with R2 write access (`wrangler login`, or `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` env vars -- same auth as `migrations/backup/index.ts`).

### How many copies we keep, and why

| Where | What | Copies kept | Why |
| :--- | :--- | :--- | :--- |
| `db-backups` (R2) | `Ontology_<version>.tabitha.sqlite` | Every version | The public downloads. TBTA's updater fetches them by version, and they're our history ([ADR 0025](../../docs/decisions/0025-ontology-d1-single-source-of-truth.md)) |
| `db-backups` (R2) | `Sources_<text>_<version>.tabitha.sqlite` | Every version | The public downloads, and our history |
| `db-backups-private` (R2) | `Ontology_<version>.tabitha.sqlite.sql.gz` and `Sources_<text>_<version>.tabitha.sqlite.sql.gz` | 90 days | Our own complete backup, with the change tables. Each copy also has the changes from before it, so older ones aren't needed. `fixture:ontology` builds the test fixture from one |
| `db-migration-data/snapshots` (R2) | `Ontology_<version>_fixture.tabitha.sqlite.sql` | The pinned one | Local dev and CI load it |
| `db-migration-data/raw` and `snapshots` (R2) | Everything with a date in its name: TBTA exports, and the Sources and Targets databases built from them. Sources' stop at the last migration run that built them | The latest 2 | The current one, and the one before it to compare with or go back to. Pruned by hand (`r2:prune`, then `r2:delete`) |
| D1 | Sources and Targets databases, one per migration run | The live one, plus 1 | The extra one is for a quick rollback. The weekly `D1 Cleanup` workflow deletes the rest |
| `db-generation` (R2) | The databases the generator runs against | The current pin and the previous one | See [Retention](../../apps/generator/README.md#retention) |

[`tools/r2/config.ts`](../r2/config.ts) says what each bucket is for and why it's public or private.

---

## 🔄 Running ETL Migrations

All migration commands are run from within this package directory (`cd tools/databases`). Run `bun run r2:pull -- raw` first if you don't already have the latest `raw/` files locally -- the pipeline diffs new input against the previous dated version to decide what needs rebuilding.

### 1. Full Migration (Orchestrator)

Runs all migrations sequentially against a directory of TBTA database exports, or a zip bundle containing them:

```bash
cd tools/databases
bun run migrate "<path_to_tbta_dbs_dir_or_zip>" YYYY-MM-DD
```

The orchestrator only reprocesses what actually changed: staging skips restaging any individually-delivered database (Swahili, English, etc.) that's byte-identical to the last run, and each project's Targets output is either skipped entirely, incrementally rebuilt from the changed inputs on top of the prior output, or fully rebuilt, depending on what changed. A delivery doesn't need every database: one holding only target-language databases (e.g. `Indonesian.sqlite`) rebuilds just those projects' Targets. The delivery is copied into a temp working directory and never modified. Files may carry plain TBTA names (`English.sqlite`) or dated ones (`English_2026-11-19.tbta.sqlite`). `tbta-utils` comes from the TBTA release pinned in `migrations/tbta_utils.ts` (downloaded from `CanIL-CA/tbta-public` on first use, checksum-verified, cached in `.cache/tbta`), and a run stops when a newer TBTA release is out, so the pin gets bumped and its subcommands rechecked in a reviewed change. Its one job: a delivery with a new `English.sqlite` gets its inflection files (`export-lexical-forms`), run beside the latest `Bible` in `raw/`, since deliveries no longer carry one. `tbta_utils` works on copies of them in a folder of its own. A delivered `Sources_Complex` is ignored, and so is a delivered `Sample`, which only TBTA uses. A delivered `Bible`, `GrammarIntroduction` or `CommunityDevelopmentTexts` stops the run before anything is staged: the live Sources databases are the source of truth, edited on the Sources website ([ADR 0030](../../docs/decisions/0030-sources-d1-source-of-truth.md)), so a fix to a source text is made there. A delivery doesn't need an `Ontology.sqlite`, either: the orchestrator downloads the live Ontology backup whose version matches English's `OntologyVersion` (`db-backups.tabitha.bible/Ontology_<version>.tabitha.sqlite`), since `tbta_utils` silently produces garbage against any other version. The Ontology is never staged or deployed, because the live Ontology D1 is the source of truth ([ADR 0025](../../docs/decisions/0025-ontology-d1-single-source-of-truth.md)). If a run fails, the working directory is kept and its path printed, so `TBTA.log` can be read.

Before the long steps, the run checks two things. If a database is about to be rebuilt with no new export in the delivery (after a schema change, say), it lists the earlier exports it would use and asks before going on, so a newer export that never made it into the delivery isn't silently skipped. And each run's outputs are named for it, never reused: a second run on a date that already has one in D1, `manifest.json`, `raw/` or `snapshots/` is named `<date>-2` (then `-3`, and so on), so it writes `Targets_Tagalog_2026-12-04-2.tabitha.sqlite` and deploys D1 `Targets_Tagalog_2026-12-04-2`. Code that reads these names parses them with `parse_dated_name` and sorts them with `sort_by_run` (`@tabitha/domain/patterns`), since an alphabetical sort puts `2026-12-04-2` before `2026-12-04`. Listing D1 for that check also catches a missing Cloudflare token before any work is done.

Each rebuilt output that passes validation is then deployed: the orchestrator creates a new D1 database named for the run (e.g. `Targets_English_2026-09-29`), loads its snapshot, and repoints the binding in `apps/targets/wrangler.jsonc` at it. Targets' `previews` entries share production's databases, so they move too. A new database also gets D1 read replication turned on, since it starts with it off (`migrations/deploy.ts`). Production keeps reading the old database until that `wrangler.jsonc` change is merged and deployed. This needs `wrangler login` (or `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID`) with D1 write access. Afterwards, run `bun run r2:push` and commit the updated `manifest.json` alongside the `wrangler.jsonc` change.

### 2. Individual Database Migrations

Each migration pipeline can also be run independently:

#### Targets Migration (Multi-Language)

Accepts the base English database and any number of additional target language databases:

```bash
cd tools/databases
bun run migrate:targets \
  databases/English_YYYY-MM-DD.tbta.sqlite \
  databases/Swahili_YYYY-MM-DD.tbta.sqlite \
  databases/Indonesian_YYYY-MM-DD.tbta.sqlite \
  databases/Targets_YYYY-MM-DD.tabitha.sqlite
```

`migrations/targets/schema.ts` holds the schema and `TARGETS_SCHEMA_VERSION`, which a build seeds into the output's `Version` table (`version TEXT`, one semver row with the Ontology's meaning: MAJOR.MINOR is the schema, PATCH is the content; it survives the SQL dump into D1). Bump it with any schema change (MINOR for an additive one, MAJOR for a breaking one): copying a prior output forward keeps its tables as they were, so the plan fully rebuilds every output whose MAJOR.MINOR differs, or whose version is missing, whether or not its export changed. A rebuild starts the content at PATCH 0; PATCH alone never triggers one. Builds end in `journal_mode = DELETE` so the plan can open outputs read-only.

#### Sources

Sources isn't built here any more. The three live Sources D1 databases are the source of truth: encoders edit them on the Sources website, and schema changes are the D1 migrations in `apps/sources/migrations/sources/` ([ADR 0030](../../docs/decisions/0030-sources-d1-source-of-truth.md)). They keep the dated names (`Sources_<text>_<date>`) of the last migration runs that built them. `migrations/sources/schema.ts` still holds the schema those runs built (version 1.3), which the migrations start from.

A text's database has no `Features` table: Sources reads the feature definitions from the Ontology ([ADR 0029](../../docs/decisions/0029-feature-definitions-in-the-ontology.md)). Its `Version` row also holds `ontology_version`, the Ontology version its encodings need, for TBTA to warn when its own Ontology is older (#341); the Sources app updates it from the live Ontology whenever it applies a change. Verse status covers only the Bible (see "Verse Status" below); the other texts have an empty `ChapterStatus` table, which the app's status lookups still read.

Adding a source text has no pipeline now: add it to `SOURCE_TEXTS`, create its database, apply the Sources migrations, and bind it as `DB_Sources_<text>` in `apps/sources/wrangler.jsonc`, with its own Previews copy (`Sources_<text>_preview_<date>`, then `refresh:preview sources`). How it gets its first rows isn't decided yet (see ADR 0030's open questions).

#### Ontology Examples

The Ontology isn't migrated: the live D1 is the source of truth, and its schema changes are D1 migrations in `apps/ontology/migrations/ontology/`. TBTA's complex concept rules are the one thing this pipeline still brings in (below). Migration runs no longer rebuild the Ontology's `Exhaustive_Examples`. The examples move to the Sources databases, each holding its own text's, and a scheduled job in the Sources app keeps them current ([ADR 0030](../../docs/decisions/0030-sources-d1-source-of-truth.md)). Until a 5.0.0 Ontology migration drops it, the Ontology's table stays as the last migration run left it.

#### Moving the Examples to Sources (One Time)

The examples are moving from the Ontology to the Sources databases, each holding its own text's ([#359](https://github.com/CanIL-CA/tabitha/issues/359)). `examples:copy` does it once, after the last TBTA delivery's migration run and before its branch merges, while nothing reads the new Sources databases yet:

1. Apply the Sources migrations to the new databases, which adds the empty table and the `examples_rules_version` column ([apps/sources/migrations/sources/README.md](../../apps/sources/migrations/sources/README.md)).
2. Copy from an Ontology whose examples were rebuilt from that delivery. The run has already rebuilt the Previews copy:

   ```bash
   cd tools/databases
   bun run examples:copy preview
   ```

It copies one book at a time into the databases that `apps/sources/wrangler.jsonc` names, then checks that every book's totals match. Once a text's books all match, it sets `examples_rules_version` on every verse to the Ontology's rules version and raises the Sources patch version. Afterwards, `bun run refresh:preview sources` brings the new texts and their examples to Previews. If it fails partway, run it again: books that already match are skipped.

#### Ontology Features

The Ontology's `Features` table holds the global feature definitions ([ADR 0029](../../docs/decisions/0029-feature-definitions-in-the-ontology.md)). `0002_add_features.sql` created it. When TBTA's embedded JSON changes, `features:ontology` generates a new D1 migration that replaces every row and bumps the Ontology's patch version. It reads only the `Original*` columns, records the TBTA commit the file came from, and refuses a file with uncommitted changes. Pass the JSON from a TBTA checkout and the next migration file to write:

```bash
cd tools/databases
bun run features:ontology <tbta>/TbtaLib/embed/target_features_source.json \
  ../../apps/ontology/migrations/ontology/<next number>_update_features.sql
```

Then apply it as any other Ontology migration ([apps/ontology/migrations/ontology/README.md](../../apps/ontology/migrations/ontology/README.md)). The patch bump is worked out from the live version when the migration runs, so a concept approved meanwhile isn't overwritten, and it tells TBTA's "Check for Updates" there's a new Ontology, though TBTA still takes its feature definitions from its own embedded JSON.

#### Ontology Complex Concept Rules

The shared complex concept insertion rules (`Rules_ComplexConcepts`, versioned by `Properties.ComplexConceptInsertionRulesVersion`) are still edited in TBTA, so they're the one part of a delivered Ontology that reaches the live D1 ([#272](https://github.com/CanIL-CA/tabitha/issues/272)). `rules:import` replaces every rule and the rules version, and bumps the Ontology's patch version, which tells TBTA's updater there's an update. It refuses to write unless the delivered rules version is newer than the live one and the table has the same columns. Pass the delivery (a directory or zip, as for `migrate`) or the Ontology file itself:

```bash
cd tools/databases
bun run rules:import <production|preview> "<delivery directory, zip, or Ontology .sqlite>"
```

When a delivery holds an Ontology with newer rules, `migrate` imports them into the Previews copy and prints the command for production.

A delivery should include an Ontology only when TBTA has new rules, copied into it from the English project under a new rules version. Nothing else in a delivered Ontology is read: `tbta_utils` uses the live backup that matches English, and its concepts are ignored. If the rules changed but their version didn't, `migrate` skips them, so ask for a delivery with the version bumped rather than importing by hand.

#### Previews Copies

Ontology's and Sources' per-PR Previews write to their own copies of `DB_Ontology` and the `DB_Sources_<text>` databases, shared by every open PR. `refresh:preview` resets an app's copies to the data in the databases its `wrangler.jsonc` binds for production, keeping their names and ids. Run it after applying a migration to production, or before testing a write-heavy PR; it discards anything written on Previews since the last refresh:

```bash
cd tools/databases
bun run refresh:preview <ontology|sources>
```

Each production database can't answer queries while it's exported: about a minute for the Ontology, and a few seconds for Sources until its examples move in.

#### Auth

The Auth database isn't part of this pipeline. Its whole schema (permission tables and Better Auth's tables) is owned by D1 migrations in `packages/auth/migrations/`, which `db:load` applies to an empty local database ([ADR 0021](../../docs/decisions/0021-better-auth-sessions-in-d1.md)).

#### Verse Status

The encoding team tracks each Bible passage as a card on the [Kanboard](https://kanboard.canil.ca) board "Bible Master Encoding": the card's title names the passage (`Romans 1:1-16`) and its column is its stage. `migrations/sources/kanboard_status.ts` reads every card, open and closed, and maps each column to one of the five statuses the Sources app shows (`STATUS_BY_COLUMN`). A card in a column with no mapping stops the run, so a new or renamed column gets a status before anything is written. Cards whose title isn't a Bible passage (test cards) are skipped, and two cards with the same title are reported. A verse or chapter with no card is Not Started, including one whose card was deleted or retitled.

It reads Kanboard as the viewer-only user `tabitha-status` (`tools/databases/.env`). Put that user's API token in `tools/databases/.env.local` as `KANBOARD_TOKEN`.

The `Verse Status` GitHub workflow runs this every day, and it can also be run by hand:

```bash
cd tools/databases
bun run migrate:status [d1_database_name]
```

With no name it updates the database production binds (`DB_Sources_Bible` in `apps/sources/wrangler.jsonc`). It reads that database's current verse and chapter statuses and works out what Kanboard changes. When nothing changed it stops there; otherwise it applies the statements to D1. Nothing else is written: the live database is the source of truth ([ADR 0030](../../docs/decisions/0030-sources-d1-source-of-truth.md)), the nightly backup carries the statuses into the public download, and `raw/` and `snapshots/` keep the last migration run's copies. It needs Cloudflare access with D1 write.
