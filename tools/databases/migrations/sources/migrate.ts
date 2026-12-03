import Database from 'bun:sqlite'
import { find_source_text } from '@tabitha/domain/source'
import { migrate_source_features } from './migrate_source_features'
import { migrate_source_texts } from './migrate_source_texts'
import { basename, join } from 'path'
import { create_chapter_status_table, migrate_source_status } from './migrate_source_status'
import { bun_sqlite_runner } from './sql_runner'
import { create_logger } from '../log'

const log = create_logger('Sources migration')

// The verse-status CSVs (data/status/) cover only the Bible.
const STATUS_SOURCE_TEXT = 'Bible'

// One source text per database (docs/decisions/0028-per-text-sources-databases.md). The inputs are the
// ones the plan found changed: the text's own TBTA export, TBTA's Sample (for Features), or both.
// usage: `bun sources/migrate.ts [raw/<text>_YYYY-MM-DD.tbta.sqlite] [raw/Sample_YYYY-MM-DD.tbta.sqlite] raw/Sources_<text>_YYYY-MM-DD.tabitha.sqlite`
const args = Bun.argv.slice(2)
if (args.length < 2) {
	throw new Error('Usage: bun sources/migrate.ts [<text_db_path>] [<Sample_db_path>] <Sources_<text>_db_path>')
}

const tabitha_db_name = args.pop()!
const [, text_name, date] = basename(tabitha_db_name).match(/^Sources_(.+)_(\d{4}-\d{2}-\d{2})\.tabitha\.sqlite$/) ?? []
const text = text_name && find_source_text(text_name)
if (!text || !date) {
	throw new Error(`Expected the output to be named Sources_<text>_YYYY-MM-DD.tabitha.sqlite, with <text> in SOURCE_TEXTS, but got "${tabitha_db_name}".`)
}

const sample_db_path = args.find(arg => basename(arg).startsWith('Sample_'))
const tbta_sources_from_input = args.filter(arg => arg !== sample_db_path)
const unexpected = tbta_sources_from_input.filter(arg => !basename(arg).startsWith(`${text}_`))
if (unexpected.length > 0) {
	throw new Error(`Sources_${text} only takes ${text}'s TBTA export (and Sample), but got: ${unexpected.join(', ')}`)
}

const tabitha_sources_db = new Database(tabitha_db_name)

// drastic perf improvement: https://www.sqlite.org/pragma.html#pragma_journal_mode
tabitha_sources_db.run('PRAGMA journal_mode = WAL')

migrate_source_texts({ tabitha_sources_db, tbta_sources_from_input })

if (sample_db_path) {
	const tbta_sample_db = new Database(sample_db_path, { readwrite: true, create: false })
	migrate_source_features({ tbta_db: tbta_sample_db, sources_db: tabitha_sources_db })
} else {
	log.step('Skipping Features migration -- Sample unchanged since the prior output.')
}

const runner = bun_sqlite_runner(tabitha_sources_db)
if (text === STATUS_SOURCE_TEXT) {
	await migrate_source_status({ runner, csv_dir: join(import.meta.dir, '../../data/status'), date })
} else {
	// No status data for this text, but the app's status lookups still read the table.
	create_chapter_status_table(runner)
}

create_indexes(tabitha_sources_db)

log.step(`Optimizing ${tabitha_db_name}...`)
tabitha_sources_db.run('VACUUM')
log.summary()

// idx_sources_verse serves single-verse lookups; idx_sources_reference covers the DISTINCT
// book/chapter listings. NOCASE so the `id_primary = ? COLLATE NOCASE` lookups can use it.
function create_indexes(tabitha_sources_db: Database) {
	log.step('Creating indexes...')
	tabitha_sources_db.run('CREATE INDEX IF NOT EXISTS idx_sources_verse ON Sources (id_secondary, id_tertiary)')
	tabitha_sources_db.run('CREATE INDEX IF NOT EXISTS idx_sources_reference ON Sources (id_primary COLLATE NOCASE, id_secondary, id_tertiary)')
}
