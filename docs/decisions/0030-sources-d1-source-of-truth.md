# 0030: The live Sources D1 databases are the source of truth

## Status

Accepted (2026-12-18), takes effect at the release ([issue #360](https://github.com/CanIL-CA/tabitha/issues/360)).

## Context

Sources follows the flow the Ontology followed before [0025](./0025-ontology-d1-single-source-of-truth.md). Each TBTA delivery carries a `Bible`, `GrammarIntroduction` or `CommunityDevelopmentTexts` export, `tools/databases` migrates it into a brand-new dated D1 (`Sources_<text>_<date>`, [0028](./0028-per-text-sources-databases.md)), and a PR repoints `apps/sources/wrangler.jsonc` at it. The concept examples are built from Sources and rebuilt in the Ontology's `Exhaustive_Examples` table ([0025](./0025-ontology-d1-single-source-of-truth.md)).

That stops fitting once source texts are edited in tabitha ([issue #266](https://github.com/CanIL-CA/tabitha/issues/266)). Edits are saved to the live database as change batches, and the public history page lists them. A database rebuilt from TBTA's export would leave those edits behind, which is the reason 0025 gave for the Ontology. Once #266 is in place, encoders edit on the Sources website instead of in TBTA.

The examples also sit in the wrong place. An example comes from a verse of one source text, so it belongs to a version of that text, not to the Ontology ([issue #351](https://github.com/CanIL-CA/tabitha/issues/351)). In the Ontology, every Sources change means rebuilding the whole table there.

Classic TBTA reads the examples from its local `Ontology.sqlite`, which it downloads from tabitha. Its source texts still come from its own files.

The release (#360), planned for early 2027, ships all of this at once: the website editing, the examples in Sources, and a TBTA that reads tabitha's Sources files. With one release there's no in-between stage in which the examples or the source texts need upkeep in two places.

## Decision

**At the release, the three live Sources D1 databases (`DB_Sources_Bible`, `DB_Sources_GrammarIntroduction`, `DB_Sources_CommunityDevelopmentTexts`) become the source of truth. They're never replaced; changes are made to them in place.**

- **Encoders edit on the Sources website.** Edits made in TBTA stay in that user's local files and never flow back to tabitha ([tbta #61](https://github.com/CanIL-CA/tbta/issues/61)), as 0025 settled for the Ontology.
- **Migration runs stop building Sources.** `plan.ts` and the orchestrator no longer plan Sources tasks, and the `Sources_Complex` generation that fed the examples goes with them. A delivery that holds a `Bible`, `GrammarIntroduction`, `CommunityDevelopmentTexts` or `Sample` export fails the run with an error, rather than being skipped, so nobody mistakes it for an update. Targets keep their pipeline. The databases keep their dated names; renaming would mean new databases.
- **Verse status is written to D1 only.** The daily Verse Status workflow ([issue #73](https://github.com/CanIL-CA/tabitha/issues/73)) reads and writes the live Bible database and no longer pushes a raw file back to R2, which would be stale after the first website edit.
- **Schema changes are D1 migrations** in `apps/sources/migrations/sources`, one set applied to all three databases, as for the Ontology.
- **Each Sources database holds its own text's examples** in `Exhaustive_Examples`. A scheduled job in the Sources app ([issue #359](https://github.com/CanIL-CA/tabitha/issues/359), run by the scheduler of [0018](./0018-scheduled-work-via-scheduler-worker.md)) keeps them current:
  - Each verse records the Ontology's complex concept insertion rules version its examples were built with. A new rules version puts every verse out of date, and an edit puts that verse out of date.
  - Each run rebuilds a limited number of out-of-date verses, so a full rebuild spreads over several runs. A verse edited while a run was working on it stays out of date.
  - Only the run that leaves no verse out of date raises the database's patch version, so a full rebuild is one version.
- **`Concepts.occurrences` stays in the Ontology**, since it counts examples across all three texts. The scheduled job has the Ontology recount it.
- **The Ontology drops `Exhaustive_Examples`** in a 5.0.0 migration. Dropping a table is a MAJOR bump, so TBTA installs that only accept 4.x keep their current file.
- **TBTA reads tabitha's Sources files** (tbta #61). Its "Check for Updates" reads the Sources downloads page, as it does the Ontology's, and reads examples from every Sources file the user has. A missing file is skipped; a file without the examples table is an error.
- **Local dev and CI load pinned fixtures, one per database.** `manifest.json`'s `pinned_snapshots` names one for each `DB_Sources_<text>` binding, as it does for `DB_Ontology`. A `fixture:sources` command builds each one from the nightly full copy, with the change tables emptied, because the fixture is public, and a sample of about 10 examples per concept. `db:load` loads the pin and then applies newer migrations. Moving a pin is a small PR, so the test data only changes when someone chooses to change it. Until the first pins land, `db:load` keeps loading the last migration run's dated snapshots.
- **Previews keep their own copies**, refreshed on demand with `refresh:preview sources`, as for the Ontology.
- **The databases bound before the release stay**, unbound, as rollback copies.

## Alternatives considered

- **Keep migration runs and carry the website's edits forward.** This keeps the rebuild-from-TBTA model, but the carry-forward has to know every table tabitha writes, the deploy and binding PR stay, and encoders would have two places to edit. 0025 rejected it for the Ontology for the same reasons.
- **Keep the examples in the Ontology, rebuilt in place** (0025). This needs no TBTA change for the examples, but every Sources edit would change the Ontology and its version, and the whole table would be rebuilt for a one-verse edit.
- **Examples in the Bible's database only.** TBTA would need one file instead of three, but 64 of 6,227 concepts would have no examples and 836 would have fewer.
- **Copy the examples back into the Ontology download.** Installed TBTA would keep working unchanged, but the backup would have to merge three databases' tables into a fourth.
- **For local dev and CI:**
  - **Full copies.** These match production, but the Bible alone is about 173 MB with its examples.
  - **Fixtures that always follow the latest backup.** These are always fresh, but test results could change overnight with no code change.
  - **Keep the last migration run's snapshots.** Nothing to build, but they never get examples or anything edited on the website.
  - **One fixture pin for all three databases.** One pin is simpler, but each text has its own version, so each gets its own pin.

## Consequences

- TBTA deliveries can no longer change a source text. A fix to a source text is made on the website.
- An edit's examples lag behind it until the scheduled job reaches that verse, and a new rules version leaves examples out of date for several runs.
- TBTA installs that only accept a 4.x Ontology keep their examples but get no more Ontology updates until the user upgrades TBTA.
- The Bible's download grows from about 84 MB to about 173 MB, since it now carries the Bible's examples.
- The pre-release databases are deleted by hand some time after the release. Until then they're the rollback, along with D1 Time Travel.
- Adding a source text no longer has a pipeline to create its first database (0028), so it's done by hand: create the database, apply the migrations, and bind it.

## Open questions

- **How often the scheduled job runs**: every day or every few hours. It depends on how fast encoders expect to see their edits in the examples.
- **How a new source text gets its first rows.** 0028's path ran a TBTA export through the pipeline. Whether that becomes a one-time import, a website feature, or something else isn't decided. Missions Documents (0028) waits on this as well.
- **When the pre-release databases are deleted.**
