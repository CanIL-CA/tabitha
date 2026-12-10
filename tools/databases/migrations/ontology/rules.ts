import Database from 'bun:sqlite'
import { existsSync } from 'fs'
import { extname, join } from 'path'
import { intake } from '../intake'
import { create_logger } from '../log'
import { run_sqlite3_for_d1 } from '../sqlite_for_d1'
import { execute_file, parse_target, query_remote, read_ontology_database_name, type OntologyTarget } from './live'

const log = create_logger('Ontology rules')

const USAGE = 'Usage: bun run rules:import <production|preview> <TBTA delivery (directory or zip), or an Ontology .sqlite>'

const RULES_TABLE = 'Rules_ComplexConcepts'

/**
 * The shared complex concept insertion rules in an Ontology: the rows of Rules_ComplexConcepts and the
 * version TBTA gives them. TBTA is still where they're edited (in the English project, which copies
 * them into its Ontology), so a delivered Ontology is how newer ones reach the live D1 (#272).
 */
export type RulesState = {
	rules_version: number
	columns: string[]
	row_count: number
	version: string
}

// Runs as is on the live D1 and on a delivered file, so both are described the same way.
const RULES_STATE_SQL = `
SELECT
	(SELECT ComplexConceptInsertionRulesVersion FROM Properties) AS rules_version,
	(SELECT json_group_array(name) FROM pragma_table_info('${RULES_TABLE}')) AS columns,
	(SELECT COUNT(*) FROM ${RULES_TABLE}) AS row_count,
	(SELECT version FROM Version) AS version
`

type RulesStateRow = Omit<RulesState, 'columns'> & { columns: string }

// Version is MAJOR.MINOR.PATCH, and a data change bumps only the patch (CONTRIBUTING's semver section).
// It's worked out in SQL from the version at the moment the import runs, so a concept approved since
// the import read the live state isn't overwritten.
export const BUMP_PATCH_SQL = `
UPDATE Version SET version =
	substr(version, 1, instr(version, '.') + instr(substr(version, instr(version, '.') + 1), '.'))
	|| (CAST(substr(version, instr(version, '.') + instr(substr(version, instr(version, '.') + 1), '.') + 1) AS INTEGER) + 1);
`

export function read_delivered_rules({ ontology_path }: {
	ontology_path: string
}): RulesState {
	const db = new Database(ontology_path, { readonly: true })
	try {
		const row = db.query<RulesStateRow, []>(RULES_STATE_SQL).get()
		if (!row) throw new Error(`Couldn't read the complex concept rules in ${ontology_path}.`)
		return to_rules_state(row)
	} finally {
		db.close(true)
	}
}

export async function read_live_rules({ database_name }: {
	database_name: string
}): Promise<RulesState> {
	const [row] = await query_remote<RulesStateRow>({ database_name, query: RULES_STATE_SQL })
	if (!row) throw new Error(`Couldn't read the complex concept rules in ${database_name}.`)
	return to_rules_state(row)
}

function to_rules_state(row: RulesStateRow): RulesState {
	return { ...row, columns: JSON.parse(row.columns) as string[] }
}

/** True when the delivered rules carry a newer version than the live ones. */
export function is_newer_rules_version({ delivered, live }: {
	delivered: number
	live: number
}): boolean {
	return Math.round(delivered * 10_000) > Math.round(live * 10_000)
}

// TBTA stores the version as a 4-byte float, so 1.04 reads back as 1.0399999618530273.
export function rules_version_label(rules_version: number): string {
	return String(Number(rules_version.toFixed(4)))
}

/** Why the delivered rules can't replace the live ones, or null when they can. */
export function rules_import_problem({ delivered, live }: {
	delivered: RulesState
	live: RulesState
}): string | null {
	if (delivered.row_count === 0) return `The delivered Ontology has no rows in ${RULES_TABLE}.`

	const missing = live.columns.filter(column => !delivered.columns.includes(column))
	const extra = delivered.columns.filter(column => !live.columns.includes(column))
	if (missing.length > 0 || extra.length > 0) {
		return `The delivered ${RULES_TABLE} has different columns from the live one (missing: ${missing.join(', ') || 'none'}; extra: ${extra.join(', ') || 'none'}).`
	}

	if (!is_newer_rules_version({ delivered: delivered.rules_version, live: live.rules_version })) {
		return `The delivered rules (version ${rules_version_label(delivered.rules_version)}) aren't newer than the live ones (${rules_version_label(live.rules_version)}).`
	}

	return null
}

/** Replaces every rule and the rules version, and bumps the Ontology's patch version. */
export function rules_import_sql({ inserts, rules_version }: {
	inserts: string
	rules_version: number
}): string {
	return [
		`DELETE FROM ${RULES_TABLE};`,
		inserts.trim(),
		`UPDATE Properties SET ComplexConceptInsertionRulesVersion = ${rules_version};`,
		BUMP_PATCH_SQL.trim(),
		'',
	].join('\n')
}

/**
 * Replaces the live Ontology's complex concept insertion rules with a delivered Ontology's, when the
 * delivered rules version is newer. The bumped version is what tells TBTA's updater there's an update.
 */
export async function import_rules({ target, ontology_path }: {
	target: OntologyTarget
	ontology_path: string
}): Promise<void> {
	const database_name = await read_ontology_database_name(target)
	const delivered = read_delivered_rules({ ontology_path })
	const live = await read_live_rules({ database_name })

	const problem = rules_import_problem({ delivered, live })
	if (problem) throw new Error(`${problem} Nothing was written to ${database_name}.`)

	// Naming the columns in each INSERT keeps the import right whatever order TBTA's table has them in.
	// Every rule's text has line breaks, which newer sqlite3 would otherwise write with unistr().
	const inserts = await run_sqlite3_for_d1([ontology_path, '-cmd', '.headers on', '-cmd', `.mode insert ${RULES_TABLE}`, `SELECT * FROM ${RULES_TABLE} ORDER BY ID`])
	const sql_file = `raw/.ontology-rules-${target}.sql`
	await Bun.write(sql_file, rules_import_sql({ inserts, rules_version: delivered.rules_version }))

	log.step(`Replacing ${live.row_count} rules (version ${rules_version_label(live.rules_version)}) in ${database_name} with ${delivered.row_count} (version ${rules_version_label(delivered.rules_version)})...`)
	await execute_file({ database_name, file: sql_file })

	const imported = await read_live_rules({ database_name })
	const fingerprint_query = rules_fingerprint_sql(delivered.columns)
	const [imported_fingerprint] = await query_remote<RulesFingerprint>({ database_name, query: fingerprint_query })
	const delivered_fingerprint = read_local_fingerprint({ ontology_path, query: fingerprint_query })
	if (!Bun.deepEquals(imported_fingerprint, delivered_fingerprint) || is_newer_rules_version({ delivered: delivered.rules_version, live: imported.rules_version })) {
		throw new Error(`The import into ${database_name} doesn't match the delivered rules: it has ${JSON.stringify(imported_fingerprint)} at version ${rules_version_label(imported.rules_version)}, but the delivery has ${JSON.stringify(delivered_fingerprint)} at ${rules_version_label(delivered.rules_version)}. Check it by hand.`)
	}
	log.success(`Imported ${imported.row_count} complex concept rules into ${database_name} (Ontology ${live.version} -> ${imported.version}).`)
}

type RulesFingerprint = { row_count: number, total_length: number }

// The rows and the total length of every value: cheap to compute on both sides, and it catches
// text altered on the way in, such as line endings losing their carriage returns.
function rules_fingerprint_sql(columns: string[]): string {
	const lengths = columns.map(column => `COALESCE(length("${column}"), 0)`).join(' + ')
	return `SELECT COUNT(*) AS row_count, SUM(${lengths}) AS total_length FROM ${RULES_TABLE}`
}

function read_local_fingerprint({ ontology_path, query }: {
	ontology_path: string
	query: string
}): RulesFingerprint | null {
	const db = new Database(ontology_path, { readonly: true })
	try {
		return db.query<RulesFingerprint, []>(query).get()
	} finally {
		db.close(true)
	}
}

// TBTA rewrites References with where each rule last fired, and renumbers ID, so neither is a change.
const RULE_COLUMNS_NOT_COMPARED = ['ID', 'References']

/**
 * Whether two language databases hold different complex concept insertion rules. The rules are
 * written in the English project, and its own rules version is never bumped, so their content is
 * the only sign they changed. Row order doesn't count.
 */
export function complex_rules_differ({ language_path, previous_language_path }: {
	language_path: string
	previous_language_path: string
}): boolean {
	const [rules, previous_rules] = [language_path, previous_language_path].map(path => read_comparable_rules({ path }))
	return !Bun.deepEquals(rules, previous_rules)
}

function read_comparable_rules({ path }: { path: string }): string[] {
	const db = new Database(path, { readonly: true })
	try {
		const columns = db.query<{ name: string }, []>(`SELECT name FROM pragma_table_info('${RULES_TABLE}')`).all()
			.map(column => column.name)
			.filter(name => !RULE_COLUMNS_NOT_COMPARED.includes(name))
		const row_sql = `json_object(${columns.map(column => `'${column}', "${column}"`).join(', ')})`
		return db.query<{ row: string }, []>(`SELECT ${row_sql} AS row FROM ${RULES_TABLE}`).all().map(rule => rule.row).sort()
	} finally {
		db.close(true)
	}
}

/** Accepts what a TBTA delivery comes as (a directory or zip, through intake) as well as a plain Ontology file. */
async function with_delivered_ontology({ source, use }: {
	source: string
	use: (ontology_path: string) => Promise<void>
}): Promise<void> {
	if (extname(source).toLowerCase() === '.sqlite') return await use(source)

	const { working_dir, cleanup } = await intake(source)
	try {
		const ontology_path = join(working_dir, 'Ontology.sqlite')
		if (!existsSync(ontology_path)) throw new Error(`${source} has no Ontology database.`)
		await use(ontology_path)
	} finally {
		await cleanup()
	}
}

if (import.meta.main) {
	const [target_arg, source] = Bun.argv.slice(2)
	if (!source) throw new Error(USAGE)

	const target = parse_target(target_arg)
	await with_delivered_ontology({ source, use: ontology_path => import_rules({ target, ontology_path }) })
	log.summary()
}
