# 0028: One D1 database per source text

## Status

Accepted (2026-11-30). Closes [issue #293](https://github.com/CanIL-CA/tabitha/issues/293), from [Discussion #31](https://github.com/CanIL-CA/tabitha/discussions/31).

## Context

The Sources app (`apps/sources`) served every source text from one D1 database (`DB_Sources`), with each row's text in a `type` column: `Bible`, `GrammarIntroduction` and `CommunityDevelopmentTexts`. The migration pipeline built that database as one task with every text's TBTA export as an input.

That shape lost two texts without anyone noticing. `Sources_2026-06-25` held the Bible (31,103 rows), the Grammar Introduction (881) and the Community Development Texts (147). The 2026-07-27 run was built from a delivery holding only the Bible, so its output held only the Bible. Later runs copy the prior output forward and replace only the texts whose raw export changed. The other two texts' exports were still dated 2026-02-19, so they were never reprocessed, and every database since, including the live `Sources_2026-11-19`, held the Bible alone. The Sources e2e suite asserted that `GET /` returned only the Bible, so it locked the loss in rather than catching it.

Discussion #31 gave other reasons to split, as [0012](./0012-per-project-targets-databases.md) did for Targets:

- **Simpler queries.** Nothing needs to filter on a source text when a database holds only one.
- **Independent versions and workflows.** Once sources are edited online, the Bible and the Grammar Introduction will be versioned separately, and may follow different workflows.
- **Distribution.** A team that will translate secular material but isn't ready for the Bible can be given one text without the others.
- **Test texts.** An arbitrary source text can be created for testing.

## Decision

Split Sources into one D1 database per source text, named `Sources_<text>_<date>` and bound as `DB_Sources_<text>`, the same shape as Targets.

- **Registry.** `SOURCE_TEXTS` in `packages/domain/src/source.ts` lists the source texts: `['Bible', 'GrammarIntroduction', 'CommunityDevelopmentTexts']`. Each name is also the text's `type` in a `Reference` and the prefix of its raw TBTA export. It drives the route matcher, binding resolution, `GET /`, and the pipeline's task list. Adding a text starts there.
- **Routes.** `[type=source_text]` (`apps/sources/src/params.ts`) matches a registered text case-insensitively and returns the registry's spelling, so `/bible/…` still works and queries see `Bible`. An unregistered type 404s before it reaches a database.
- **Bindings.** `hooks.server.ts` sets `locals.db` to the route's text's database, and gives every route `locals.source_db(text)`, which opens a session on first use. The batch lookups (`POST /lookup/status`, `POST /lookup/encoded`) take references from several texts at once, so they group references by text, query each text's database, and return results in request order. Phase-1 search reads only the Bible's database, as before.
- **Queries** no longer filter on `type`, and the reference index leads with `id_primary`. The `type` column stays, so `SELECT *` responses keep their shape and the Sources_Complex join in the examples loader still works. It's now the same value on every row of a database, as `project` is in each Targets database; dropping either is left for a separate change.
- **Features.** Every text's database carried the same `Features` table, built from TBTA's `Sample` export, as [0012](./0012-per-project-targets-databases.md) accepted for Targets' lookup tables. Routes that aren't about one text read it from the Bible's database. [0029](./0029-feature-definitions-in-the-ontology.md) moved the definitions to the Ontology, which Sources reads through a `DB_Ontology` binding.
- **Pipeline.** _Superseded by [0030](./0030-sources-d1-source-of-truth.md) at the release ([#360](https://github.com/CanIL-CA/tabitha/issues/360)): migration runs stop building Sources._ `plan.ts` plans one `Sources_<text>` task per text. `Sample` is a companion input: a new `Sample` rebuilds every text that has an export, but `Sample` alone doesn't make a text buildable. Only `Sources_Bible` gets verse status, which the status CSVs cover; the other texts get an empty `ChapterStatus` table. Validation fails a run whose `Sources` (or `Text`) table comes out empty, and checks the canonical book list only for the Bible. `examples:rebuild` takes every text's database.
- **The API contract doesn't change.** Request and response shapes are the same, so the editor, generator, copilot and `@tabitha/api-client` need no changes. `GET /` now returns the registry.

## Alternatives considered

**Keep one database and fix the pipeline.** Building Sources from every text's latest export each run, instead of copying forward, would have stopped this loss. It would keep the `type` filter on every query, keep every text on one version, and leave the next copy-forward bug able to drop a text silently again. With one database per text, a missing text is a missing database or an empty one, and validation stops on an empty one.

**Per-text tables in one database.** Rejected for the reasons in [0012](./0012-per-project-targets-databases.md): write locking, access control, backups and read replication are all per database in D1.

**A separate database for `Features`.** It would hold the table once, but give every encoding transform a second database to read, and break the one-text-one-database shape that makes a text easy to hand out on its own.

## Consequences

- **Adding a source text needs a Worker redeploy**, since bindings are static: add it to `SOURCE_TEXTS`, add a `DB_Sources_<text>` binding with a placeholder `database_name` and `database_id`, stage its export, and run the pipeline, which creates the database and repoints the binding.
- **`Features` is duplicated** across the text databases. It's a small lookup table.
- **Requests that span texts open one session per text.** Only the two batch lookups do this.
- **The old `Sources_<date>` databases and snapshots are no longer bound or loaded.** `cleanup:d1` keeps the newest unbound generation of the old `Sources` family as a rollback copy, as it does for any family, and deletes the rest.

## Open questions

- **Missions Documents** has a raw export (`MissionsDocuments_2026-04-29`) but has never produced a row: its references don't seem to match the `Book c:v` shape the migration parses. It holds some book introductions, and review suggested including it, pared down to the references actually used. It stays out of `SOURCE_TEXTS` until that's worked out.
- **A variable number of rows per section.** The Bible has a fixed set of verses, but the other texts don't: a section's rows should be addable and removable. Nothing in this split depends on a fixed count, but the editing workflow doesn't support adding or removing rows yet.
- **Concept examples from the other texts.** Partly answered by [0030](./0030-sources-d1-source-of-truth.md): each Sources database holds its own text's examples, and TBTA reads them from every Sources file. How the Ontology app shows them, and whether its search leaves them out, is still open. Review wants them, while keeping the Ontology's search to Bible examples. `examples:rebuild` already reads every text, but records an example only for a book listed in the Ontology's `Reference_Primary_Lookup`, which holds just the 66 Bible books. Showing Grammar Introduction or Community Development Texts examples would need rows in that table, a way for search to leave them out, and a check that the Ontology app displays them.
- **Where `Features` lives and who controls it.** Answered by [0029](./0029-feature-definitions-in-the-ontology.md): the Ontology. It's global data that the TBTA executable manages, and `Sample`, the export it's built from, is no longer updated. One option is to move it to the Ontology, which is already global and versioned, and which the TBTA executable is tied to a version of. That would also suggest tying each text's database to an Ontology version.
- **Per-text versioning** (Craig's reason above) isn't built yet. The split makes room for it but doesn't add a version to each text.
