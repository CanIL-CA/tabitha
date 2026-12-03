# 0029: The Ontology owns the feature definitions; Sources reads them through `DB_Ontology`

## Status

Accepted (2026-12-03). From [Discussion #304](https://github.com/CanIL-CA/tabitha/discussions/304), implemented under [issue #307](https://github.com/CanIL-CA/tabitha/issues/307). Answers [0028](./0028-per-text-sources-databases.md)'s open question on where `Features` lives.

## Context

Every Sources text database carries the same `Features` table, the definitions that turn an encoding's feature codes into names and values: `Number` is a noun's first feature, and `S` in that position means `Singular`. Sources reads it constantly, for the edit and display UI and for its JSON API. The Sources migration builds it from TBTA's `Sample` export, which nothing updates any more.

In TBTA, each project database has its own `Features_Source`, seeded from the JSON TBTA embeds (`TbtaLib/embed/target_features_source.json`), which replaced `Sample` as TBTA's source of truth in October 2026. Each record carries two sets of columns:

- **`Original*`** (`OriginalName`, `OriginalValues`, `OriginalExamples`): TBTA's own definitions. TBTA's update (`ImportAllNewFeatures`) pushes a new definition to existing projects only when these change, and compares a project's values against them to find the ones the user added. The word features dialog colors any value missing from `OriginalValues` as user-defined.
- **The rest** (`FeatureName`, `FeatureValues`, `FeatureExamples`, `HideFeature`, `ColumnWidth`, ...): the project's working copy, where a user can add values, rename labels and hide features.

The Ontology is already global and versioned, and it's how desktop TBTA gets updates: "Check for Updates" downloads the nightly `Ontology.sqlite` backup. Its own `Features_Source` table holds only the six "General Category" rows that group concepts, not these definitions.

## Decision

**The Ontology owns the global feature definitions, in a `Features` table. Sources reads them live through a read-only `DB_Ontology` D1 binding.**

- **What's global:** TBTA's `Original*` columns. Per-project settings stay with each project.
- **Shape:** the one Sources uses today, one row per value: `category`, `feature`, `position` (the feature's place among its category's features, which is its character offset in an encoding, from 1), `code`, `value`, `example`. `Spare` placeholder features keep their rows, since they hold positions.
- **Loading:** a D1 migration (`apps/ontology/migrations/ontology/0002_add_features.sql`) generated from TBTA's JSON by `bun run features:ontology` in `tools/databases`, which records the TBTA commit the data came from. Adding a table is a MINOR bump, to 4.1.0.
- **Editing:** read-only in TaBiThA for now. TBTA still hardcodes some feature names and positions, so a change goes into the Ontology through a new migration, until that hardcoding is dealt with.
- **Sources:** binds `DB_Ontology` (its Previews bind the Previews copy) and keeps the features query itself, since it's the only app that reads the table. The query moves to a shared package once a second reader needs it. `Features` then leaves the text databases, and with it the Sources migration's dependency on `Sample`.
- **TBTA** (Dave's call and timing): its build can generate the embedded JSON from the Ontology backup, which makes the Ontology the single source without changing TBTA at runtime. Later, TBTA can read the definitions from `Ontology.sqlite` directly.

## Alternatives considered

- **Sources calls the Ontology's API.** Rejected: feature lookups are core to every Sources page and API response, and a runtime dependency on another app's HTTP API is the kind of coupling Sources shouldn't have.
- **Copy the Ontology's `Features` into each text database at build time.** Keeps each text database self-contained, but Sources' databases will soon stop being rebuilt, so the copy would have no way to stay current.
- **Keep `Features` in Sources and refresh it from TBTA's JSON.** Leaves the definitions without a versioned home TBTA can read, and keeps two copies of global data in TaBiThA (Sources' and Targets').
- **Load the `Feature*` columns.** They're what Sources shows today, but TBTA treats them as a project's working copy, and in `Sample`'s case they hold edits that never reached `Original*`.

## Consequences

- **Sources depends on the Ontology database.** A binding to another app's D1 doesn't give Sources ownership of the schema: the Ontology's migrations stay the only place `Features` changes, and they must stay additive while Sources reads the table.
- **Sources' feature data changes slightly when it switches over**, because `Sample` was a project with its own edits. Compared with today's `Features`:
  - Clause / Rhetorical Question loses codes `a` and `b` ("Yes-No Rhetorical Question Expects 'Yes' with Negated / Affirmative Polarity"). The Bible's encodings don't use either.
  - Verb Phrase / Specific Phrase Structure Rule Code 1 lists `Unspecified` (`.`) first instead of last.
  - Some examples change: Evidentiality loses five, Illocutionary Force one, and Notional Structure Schema and Salience Band each lose a bibliography note. Surface Realization gains one. Noun / Person's Joshua 9:9 example moves from "First Exclusive as Third" to "First Inclusive as Third", and a typo fix in Rhetorical Question is undone.

  Whether any of these belong in TBTA's `Original*` columns is for Dave to decide. If so, they come in with a later migration.
- **A self-contained text database is a follow-up.** Once `Features` leaves the text databases, an exported or backed-up text database needs the features and the Ontology version they came from added to it. Nothing exports or backs up text databases yet.
- **Targets' per-project `Source_Features`** stays as it is. Eventually it should hold only each project's own settings on top of the Ontology's definitions, which is its own discussion.
