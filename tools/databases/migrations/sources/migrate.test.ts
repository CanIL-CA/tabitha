import { afterEach, describe, expect, it } from 'bun:test'
import Database from 'bun:sqlite'
import { $ } from 'bun'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

// Runs migrate.ts as the orchestrator does (`bun migrations/sources/migrate.ts <inputs...> <output>`),
// on tiny TBTA fixtures, and reads back the database it builds.

const MIGRATE = join(import.meta.dir, 'migrate.ts')

const temp_dirs: string[] = []
afterEach(() => {
	while (temp_dirs.length > 0) rmSync(temp_dirs.pop()!, { recursive: true, force: true })
})

function temp_dir(): string {
	const dir = mkdtempSync(join(tmpdir(), 'tabitha-sources-migrate-test-'))
	temp_dirs.push(dir)
	return dir
}

function make_text_export({ dir, text, references }: { dir: string, text: string, references: string[] }): string {
	const path = join(dir, `${text}_2026-11-30.tbta.sqlite`)
	const db = new Database(path)
	db.run('CREATE TABLE Chapter1 (Reference TEXT, Verse TEXT, AnalyzedVerse TEXT, Notes TEXT)')
	for (const reference of references) db.run("INSERT INTO Chapter1 VALUES (?, 'phase 1', '~encoded~', '')", [reference])
	db.close(true)
	return path
}

function make_sample_export(dir: string): string {
	const path = join(dir, 'Sample_2026-11-30.tbta.sqlite')
	const db = new Database(path)
	db.run('CREATE TABLE Features_Source (ID INTEGER, SyntacticCategory INTEGER, FeatureName TEXT, FeatureValues TEXT, FeatureExamples TEXT)')
	db.run("INSERT INTO Features_Source VALUES (1, 1, 'Number', 'Singular/S|Plural/P|', 'one|many|')")
	db.close(true)
	return path
}

async function migrate(args: string[]) {
	return await $`LOG_LEVEL=quiet bun ${MIGRATE} ${args}`.quiet().nothrow()
}

function read(path: string) {
	const db = new Database(path, { readonly: true })
	const tables = db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(row => row.name)
	const sources = db.query('SELECT type, id_primary, id_secondary, id_tertiary FROM Sources').all()
	const chapter_statuses = tables.includes('ChapterStatus') ? db.query('SELECT * FROM ChapterStatus').all() : null
	const features = tables.includes('Features') ? db.query('SELECT category, feature, code, value FROM Features ORDER BY code').all() : null
	db.close(true)
	return { tables, sources, chapter_statuses, features }
}

describe('sources/migrate.ts', () => {
	it('builds one source text, with an empty ChapterStatus when status data covers only the Bible', async () => {
		const dir = temp_dir()
		const text_export = make_text_export({ dir, text: 'GrammarIntroduction', references: ['Nouns 1:1', 'Nouns 1:2'] })
		const output = join(dir, 'Sources_GrammarIntroduction_2026-11-30.tabitha.sqlite')

		const result = await migrate([text_export, output])

		expect(result.exitCode).toBe(0)
		const built = read(output)
		expect(built.sources).toEqual([
			{ type: 'GrammarIntroduction', id_primary: 'Nouns', id_secondary: '1', id_tertiary: '1' },
			{ type: 'GrammarIntroduction', id_primary: 'Nouns', id_secondary: '1', id_tertiary: '2' },
		])
		expect(built.chapter_statuses).toEqual([])
	})

	it('builds the Features table from Sample when Sample is passed', async () => {
		const dir = temp_dir()
		const text_export = make_text_export({ dir, text: 'CommunityDevelopmentTexts', references: ['Wells 1:1'] })
		const output = join(dir, 'Sources_CommunityDevelopmentTexts_2026-11-30.tabitha.sqlite')

		const result = await migrate([text_export, make_sample_export(dir), output])

		expect(result.exitCode).toBe(0)
		expect(read(output).features).toEqual([
			{ category: 'Noun', feature: 'Number', code: 'P', value: 'Plural' },
			{ category: 'Noun', feature: 'Number', code: 'S', value: 'Singular' },
		])
	})

	it("refuses another text's export, so one text's rows never land in another's database", async () => {
		const dir = temp_dir()
		const bible_export = make_text_export({ dir, text: 'Bible', references: ['Genesis 1:1'] })
		const output = join(dir, 'Sources_GrammarIntroduction_2026-11-30.tabitha.sqlite')

		const result = await migrate([bible_export, output])

		expect(result.exitCode).not.toBe(0)
		expect(result.stderr.toString()).toContain('only takes GrammarIntroduction')
	})

	it('refuses an output named for a text outside SOURCE_TEXTS', async () => {
		const dir = temp_dir()
		const text_export = make_text_export({ dir, text: 'MissionsDocuments', references: ['Letters 1:1'] })
		const output = join(dir, 'Sources_MissionsDocuments_2026-11-30.tabitha.sqlite')

		const result = await migrate([text_export, output])

		expect(result.exitCode).not.toBe(0)
		expect(result.stderr.toString()).toContain('SOURCE_TEXTS')
	})
})
