import Database from 'bun:sqlite'
import { parse_dated_name } from '@tabitha/domain/patterns'
import { find_source_text } from '@tabitha/domain/source'
import { migrate_source_texts } from './migrate_source_texts'
import { basename, join } from 'path'
import { create_chapter_status_table, migrate_source_status } from './migrate_source_status'
import { bun_sqlite_runner } from './sql_runner'
import { create_changes_tables } from './create_changes_tables'
import { create_logger } from '../log'
import { SOURCES_SCHEMA_VERSION } from './schema'
import { finish_output_journal, write_schema_version } from '../schema_version'

const log = create_logger('Sources migration')

// The verse-status CSVs (data/status/) cover only the Bible.
const STATUS_SOURCE_TEXT = 'Bible'

// One source text per database (docs/decisions/0028-per-text-sources-databases.md), built from the
// text's own TBTA export.
// usage: `bun sources/migrate.ts raw/<text>_<run>.tbta.sqlite raw/Sources_<text>_<run>.tabitha.sqlite`
const args = Bun.argv.slice(2)
if (args.length < 2) {
	throw new Error('Usage: bun sources/migrate.ts <text_db_path> <Sources_<text>_db_path>')
}

const tabitha_db_name = args.pop()!
const output_name = parse_dated_name(basename(tabitha_db_name))
const text = output_name?.extension === 'tabitha.sqlite' && output_name.family.startsWith('Sources_') ? find_source_text(output_name.family.slice('Sources_'.length)) : undefined
if (!output_name || !text) {
	throw new Error(`Expected the output to be named Sources_<text>_<run>.tabitha.sqlite, with <text> in SOURCE_TEXTS, but got "${tabitha_db_name}".`)
}
// Verse status is matched by calendar date, so a day's second run uses the same CSVs as its first.
const { date } = output_name

const unexpected = args.filter(arg => !basename(arg).startsWith(`${text}_`))
if (unexpected.length > 0) {
	throw new Error(`Sources_${text} only takes ${text}'s TBTA export, but got: ${unexpected.join(', ')}`)
}

const tabitha_sources_db = new Database(tabitha_db_name)

// drastic perf improvement: https://www.sqlite.org/pragma.html#pragma_journal_mode
tabitha_sources_db.run('PRAGMA journal_mode = WAL')

migrate_source_texts({ tabitha_sources_db, tbta_sources_from_input: args })

const runner = bun_sqlite_runner(tabitha_sources_db)
if (text === STATUS_SOURCE_TEXT) {
	await migrate_source_status({ runner, csv_dir: join(import.meta.dir, '../../data/status'), date })
} else {
	// No status data for this text, but the app's status lookups still read the table.
	create_chapter_status_table(runner)
}

create_changes_tables(runner)

create_indexes(tabitha_sources_db)

// Read by the plan, which fully rebuilds an output of a different schema version
write_schema_version({ db: tabitha_sources_db, schema: SOURCES_SCHEMA_VERSION })

log.step(`Optimizing ${tabitha_db_name}...`)
tabitha_sources_db.run('VACUUM')
finish_output_journal(tabitha_sources_db)
log.summary()

// idx_sources_verse serves single-verse lookups; idx_sources_reference covers the DISTINCT
// book/chapter listings. NOCASE so the `id_primary = ? COLLATE NOCASE` lookups can use it.
function create_indexes(tabitha_sources_db: Database) {
	log.step('Creating indexes...')
	tabitha_sources_db.run('CREATE INDEX IF NOT EXISTS idx_sources_verse ON Sources (id_secondary, id_tertiary)')
	tabitha_sources_db.run('CREATE INDEX IF NOT EXISTS idx_sources_reference ON Sources (id_primary COLLATE NOCASE, id_secondary, id_tertiary)')
}
