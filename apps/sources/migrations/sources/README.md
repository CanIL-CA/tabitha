# Sources database migrations

D1 migrations for the Sources databases. There is one database per source text ([ADR 0028](../../../../docs/decisions/0028-per-text-sources-databases.md)), and all of them have the same schema, so every file here is applied to each one.

There is no baseline: numbering starts from the schema `tools/databases` builds (`migrations/sources/schema.ts`, version 1.3).

1. Add the next numbered file. End it by setting `Version.version`: MINOR for an additive change, MAJOR for a breaking one, with the patch reset to 0.
2. Locally, `bun run db:load:sources` loads each text's snapshot and then applies every migration it doesn't have yet.
3. Before the code that needs it merges, apply it to each database, from `apps/sources`:

   ```bash
   bunx wrangler d1 migrations apply DB_Sources_Bible --remote
   bunx wrangler d1 migrations apply DB_Sources_GrammarIntroduction --remote
   bunx wrangler d1 migrations apply DB_Sources_CommunityDevelopmentTexts --remote
   ```

Previews share production's Sources databases, so applying a migration changes both.

**After a migration run:** until Sources is the source of truth, a TBTA delivery replaces these databases with new ones that have none of these migrations. Apply them again, as in step 3, as soon as the run has pointed `wrangler.jsonc` at the new databases.
