# 0031: The Ontology reads concept examples from the Sources databases through D1 bindings

## Status

Accepted (2026-12-21), takes effect at the release ([issue #360](https://github.com/CanIL-CA/tabitha/issues/360)). Implements the Ontology's side of [0030](./0030-sources-d1-source-of-truth.md) under [issue #359](https://github.com/CanIL-CA/tabitha/issues/359).

## Context

The Ontology's concept details list a concept's examples from every source text, with each book's status. Its `/examples` endpoint read them from its own `Exhaustive_Examples` table.

[0030](./0030-sources-d1-source-of-truth.md) moves the examples into the Sources databases, each holding its own text's, and drops the Ontology's table at 5.0.0. So the Ontology needs another way to read them, from three databases instead of one.

## Decision

**The Ontology binds the three Sources databases (`DB_Sources_Bible`, `DB_Sources_GrammarIntroduction`, `DB_Sources_CommunityDevelopmentTexts`) and reads their `Exhaustive_Examples` directly, read only.** This mirrors [0029](./0029-feature-definitions-in-the-ontology.md), where Sources reads the Ontology's `Features` through `DB_Ontology`.

- The bindings name the same databases as `apps/sources/wrangler.jsonc`, and a Preview binds the same Previews copies as a Sources Preview. A unit test checks that both apps name the same databases.
- Sources' migrations own the schema. The Ontology's bindings point `migrations_dir` at them, so `db:load` brings the local copies up to date, and the Ontology reads the same local files Sources does.
- `/examples` keeps its response. It reads each text's database in parallel, or only one when `source` names a text. Each book's status still comes from the Sources API, as before.
- The Ontology's own table is dropped by migration `0010_drop_exhaustive_examples.sql`, which sets the version to 5.0.0. It's applied by hand at the release, once nothing reads the table any more.

## Alternatives considered

- **An examples endpoint on Sources, called through the `SOURCES` service binding ([0023](./0023-cross-app-calls-via-service-bindings.md)).** The query would stay in the app that owns the table. But every lookup would add a call to Sources, the Ontology's new code and Sources' new endpoint would deploy separately on merge, leaving a short window with no examples, and running or testing the Ontology locally would need Sources running too.
- **Keep a copy of the examples in the Ontology.** [0030](./0030-sources-d1-source-of-truth.md) rejected copying them back, since three databases' tables would have to be merged into a fourth.

## Consequences

- Ontology code queries a table Sources owns. A Sources migration that changes `Exhaustive_Examples` has to update `apps/ontology/src/lib/server/examples.ts` too.
- When the release repoints Sources at new databases, the Ontology's bindings have to follow in the same release. After that, the databases are never replaced ([0030](./0030-sources-d1-source-of-truth.md)), so the names only change again when a source text is added, which then needs a binding in both apps.
- The Ontology's locally pinned snapshot no longer supplies examples: local dev and CI get them from the pinned Sources fixtures, which include all three texts.
