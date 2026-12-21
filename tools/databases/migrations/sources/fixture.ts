import { join } from 'node:path'
import { SOURCE_TEXTS, type SourceText } from '@tabitha/domain/source'
import { read_full_copy, SOURCES_CHANGE_TABLES } from '../backup/databases'
import { empty_tables, EXAMPLE_INSERT_PREFIX, trim_examples } from '../ontology/fixture'
import { bound_database_name, query_remote } from '../ontology/live'
import { create_logger } from '../log'

const log = create_logger('Sources Fixtures')

const CONFIG_PATH = join(import.meta.dir, '../../../../apps/sources/wrangler.jsonc')

// The Ontology's concept details lists a concept's examples from every source text, so each text
// keeps some of every concept it has. The rest are nearly all of the Bible's size and no test reads them.
const EXAMPLES_PER_CONCEPT = 10
// concept_stem, concept_sense and concept_part_of_speech
const CONCEPT_COLUMNS = 3

/**
 * Builds the Sources snapshots that local dev and CI pin (manifest.json's pinned_snapshots), one per
 * text, from the nightly backup's full copy of each text's live version, keeping a sample of
 * Exhaustive_Examples. The fixtures are public, so their change tables are empty. The full copies
 * are private: this needs a Cloudflare login. Upload each with `wrangler r2 object put`.
 */
async function build_fixtures(): Promise<void> {
	const config_text = await Bun.file(CONFIG_PATH).text()

	for (const text of SOURCE_TEXTS) {
		const database = `Sources_${text}`
		const version = await read_live_version(bound_database_name({ config_text, binding: `DB_${database}`, target: 'production' }))
		const fixture_file = `snapshots/${fixture_filename({ text, version })}`

		const sql = empty_tables({ sql: await read_full_copy({ database, version }), tables: SOURCES_CHANGE_TABLES })
		if (!has_examples(sql)) throw new Error(`${database} ${version} has no examples. The live Sources databases get theirs at the release (#360): keep the current pins until then.`)

		await Bun.write(fixture_file, trim_examples({ sql, key_columns: CONCEPT_COLUMNS, per_key: EXAMPLES_PER_CONCEPT }))
		log.success(`Wrote ${fixture_file}: pin it as "DB_${database}" in manifest.json`)
	}
}

async function read_live_version(database_name: string): Promise<string> {
	const [row] = await query_remote<{ version: string }>({ database_name, query: 'SELECT version FROM Version' })
	if (!row?.version) throw new Error(`Couldn't read the version in ${database_name}.`)
	return row.version
}

export function fixture_filename({ text, version }: {
	text: SourceText
	version: string
}): string {
	return `Sources_${text}_${version.replaceAll('.', '-')}_fixture.tabitha.sqlite.sql`
}

function has_examples(sql: string): boolean {
	return sql.includes(`\n${EXAMPLE_INSERT_PREFIX}`)
}

if (import.meta.main) {
	await build_fixtures()
	log.summary()
}
