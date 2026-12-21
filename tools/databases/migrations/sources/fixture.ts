import { join } from 'node:path'
import { SOURCE_TEXTS, type SourceText } from '@tabitha/domain/source'
import { read_full_copy, SOURCES_CHANGE_TABLES } from '../backup/databases'
import { empty_tables, EXAMPLE_INSERT_PREFIX, trim_examples } from '../ontology/fixture'
import { bound_database_name, query_remote, read_live_ontology_version } from '../ontology/live'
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
	let ontology_sql: Promise<string> | undefined
	const read_ontology_sql = () => ontology_sql ??= read_live_ontology_sql()

	for (const text of SOURCE_TEXTS) {
		const database = `Sources_${text}`
		const version = await read_live_version(bound_database_name({ config_text, binding: `DB_${database}`, target: 'production' }))
		const fixture_file = `snapshots/${fixture_filename({ text, version })}`

		const public_sql = empty_tables({ sql: await read_full_copy({ database, version }), tables: SOURCES_CHANGE_TABLES })
		const sql = has_examples(public_sql)
			? public_sql
			: fill_examples_from_ontology({ sql: public_sql, ontology_sql: await read_ontology_sql(), text })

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

// Temporary (#359): until the release, the live Sources databases have no examples, so the fixtures
// take them from the production Ontology, mapped as examples:copy maps them. Delete what follows, up
// to the main block, with copy_examples.ts when the Ontology drops Exhaustive_Examples at 5.0.0; then
// each text's full copy carries its own examples.

async function read_live_ontology_sql(): Promise<string> {
	return read_full_copy({ database: 'Ontology', version: await read_live_ontology_version('production') })
}

const ONTOLOGY_EXAMPLE = /^INSERT INTO "Exhaustive_Examples" \("concept_stem","concept_sense","concept_part_of_speech","ref_type",(?<columns>[^)]*)\) VALUES\((?<concept>'(?:[^']|'')*','(?:[^']|'')*','(?:[^']|'')*'),'(?<text>[^']*)',(?<rest>.*)$/
const ONTOLOGY_RULES_VERSION = /^INSERT INTO "Properties" \(.*"ComplexConceptInsertionRulesVersion"\) VALUES\(.*,(?<version>[\d.eE+-]+)\);$/

/**
 * Appends `text`'s examples from an Ontology export to a Sources export, without `ref_type`, and
 * marks every verse with the Ontology's complex concept rules version, as examples:copy does.
 * Each line is rewritten from the export's own text, so nothing is re-quoted.
 */
export function fill_examples_from_ontology({ sql, ontology_sql, text }: {
	sql: string
	ontology_sql: string
	text: SourceText
}): string {
	const ontology_lines = ontology_sql.split('\n')

	const examples = ontology_lines
		.filter(line => line.startsWith(EXAMPLE_INSERT_PREFIX))
		.flatMap(line => {
			const groups = line.match(ONTOLOGY_EXAMPLE)?.groups
			if (!groups) throw new Error(`Unrecognized Ontology Exhaustive_Examples row: ${line.slice(0, 200)}`)
			if (groups.text !== text) return []
			return [`${EXAMPLE_INSERT_PREFIX}("concept_stem","concept_sense","concept_part_of_speech",${groups.columns}) VALUES(${groups.concept},${groups.rest}`]
		})
	if (examples.length === 0) throw new Error(`The Ontology has no examples for ${text}.`)

	const rules_version = ontology_lines.find(line => line.startsWith('INSERT INTO "Properties" '))?.match(ONTOLOGY_RULES_VERSION)?.groups?.version
	if (!rules_version) throw new Error("Couldn't read the Ontology's ComplexConceptInsertionRulesVersion, expected as the last column of Properties.")

	return [sql.trimEnd(), ...examples, `UPDATE Sources SET examples_rules_version = ${rules_version};`, ''].join('\n')
}

if (import.meta.main) {
	await build_fixtures()
	log.summary()
}
