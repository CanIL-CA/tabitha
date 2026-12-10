import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import Database from 'bun:sqlite'
import { examples_rebuild, old_inputs_message, plan_migration } from './plan'
import { SOURCES_SCHEMA_VERSION } from './sources/schema'
import { TARGETS_SCHEMA_VERSION } from './targets/schema'
import { write_schema_version } from './schema_version'

let original_cwd: string
let temp_dir: string

beforeEach(() => {
	original_cwd = process.cwd()
	temp_dir = mkdtempSync(join(tmpdir(), 'tabitha-plan-test-'))
	mkdirSync(join(temp_dir, 'raw'))
	process.chdir(temp_dir)
})

afterEach(() => {
	process.chdir(original_cwd)
	rmSync(temp_dir, { recursive: true, force: true })
})

function touch(name: string) {
	if (!name.endsWith('.tabitha.sqlite')) {
		writeFileSync(join(temp_dir, 'raw', name), 'fixture content')
		return
	}
	const output = new Database(join(temp_dir, 'raw', name))
	write_schema_version({ db: output, schema: name.startsWith('Targets_') ? TARGETS_SCHEMA_VERSION : SOURCES_SCHEMA_VERSION })
	output.close(true)
}

describe('plan_migration', () => {
	it('does a full build for every task on a first run (no prior outputs)', async () => {
		const date = '2026-08-29'
		touch(`Bible_${date}.tbta.sqlite`)
		touch(`English_${date}.tbta.sqlite`)
		touch(`Sources_Complex_${date}.tabitha.sqlite`)

		const plan = await plan_migration(date)

		const bible = plan.tasks.find(t => t.id === 'Sources_Bible')!
		expect(bible.changed).toBe(true)
		expect(bible.previous_output_file).toBeUndefined()
		expect(bible.migrate_args).toEqual([`raw/Bible_${date}.tbta.sqlite`])
		expect(bible.output_file).toBe(`raw/Sources_Bible_${date}.tabitha.sqlite`)

		// Only the Bible has a raw file staged, so the other source texts have nothing to build.
		for (const text of ['GrammarIntroduction', 'CommunityDevelopmentTexts'] as const) {
			const task = plan.tasks.find(t => t.id === `Sources_${text}`)!
			expect(task.changed).toBe(false)
			expect(task.reason).toBe('no raw input has ever been staged for this task')
		}

		// Only English has a raw file staged -- its task does a full build; the other target-language
		// projects have nothing to build from yet and are skipped individually, not treated as errors.
		const targets_english = plan.tasks.find(t => t.id === 'Targets_English')!
		expect(targets_english.changed).toBe(true)
		expect(targets_english.migrate_args).toEqual([`raw/English_${date}.tbta.sqlite`])

		for (const project of ['Swahili', 'Indonesian', 'Tagalog'] as const) {
			const task = plan.tasks.find(t => t.id === `Targets_${project}`)!
			expect(task.changed).toBe(false)
			expect(task.reason).toBe('no raw input has ever been staged for this task')
		}
	})

	it('skips a task entirely when none of its inputs changed', async () => {
		const prior_date = '2026-08-01'
		touch(`Bible_${prior_date}.tbta.sqlite`)
		touch(`Sources_Bible_${prior_date}.tabitha.sqlite`)

		const date = '2026-08-29'
		touch(`English_${date}.tbta.sqlite`) // Targets still needs to build; Sources has nothing new
		touch(`Sources_Complex_${date}.tabitha.sqlite`)

		const plan = await plan_migration(date)

		const bible = plan.tasks.find(t => t.id === 'Sources_Bible')!
		expect(bible.changed).toBe(false)
		expect(bible.reason).toContain('no inputs changed')
		expect(bible.output_file).toBe(`raw/Sources_Bible_${prior_date}.tabitha.sqlite`)
		expect(bible.migrate_args).toEqual([])
	})

	it('copies forward and reprocesses only the changed inputs when some (not all) changed', async () => {
		const prior_date = '2026-08-01'
		touch(`Bible_${prior_date}.tbta.sqlite`)
		touch(`Sources_Bible_${prior_date}.tabitha.sqlite`)

		const date = '2026-08-29'
		touch(`Bible_${date}.tbta.sqlite`) // only Bible changed this run
		touch(`English_${date}.tbta.sqlite`)
		touch(`Sources_Complex_${date}.tabitha.sqlite`)

		const plan = await plan_migration(date)

		const bible = plan.tasks.find(t => t.id === 'Sources_Bible')!
		expect(bible.changed).toBe(true)
		expect(bible.previous_output_file).toBe(`raw/Sources_Bible_${prior_date}.tabitha.sqlite`)
		expect(bible.output_file).toBe(`raw/Sources_Bible_${date}.tabitha.sqlite`)
		expect(bible.migrate_args).toEqual([`raw/Bible_${date}.tbta.sqlite`])
	})

	it('keeps an unchanged source text on its own prior output when another text changed', async () => {
		const prior_date = '2026-08-01'
		touch(`Bible_${prior_date}.tbta.sqlite`)
		touch(`GrammarIntroduction_${prior_date}.tbta.sqlite`)
		touch(`Sources_Bible_${prior_date}.tabitha.sqlite`)
		touch(`Sources_GrammarIntroduction_${prior_date}.tabitha.sqlite`)

		const date = '2026-08-29'
		touch(`Bible_${date}.tbta.sqlite`) // only Bible changed this run
		touch(`English_${date}.tbta.sqlite`)
		touch(`Sources_Complex_${date}.tabitha.sqlite`)

		const plan = await plan_migration(date)

		expect(plan.tasks.find(t => t.id === 'Sources_Bible')!.changed).toBe(true)

		const grammar = plan.tasks.find(t => t.id === 'Sources_GrammarIntroduction')!
		expect(grammar.changed).toBe(false)
		expect(grammar.output_file).toBe(`raw/Sources_GrammarIntroduction_${prior_date}.tabitha.sqlite`)
	})

	it('fully rebuilds a source text whose prior output has another schema version, even with its export unchanged', async () => {
		const prior_date = '2026-08-01'
		touch(`Bible_${prior_date}.tbta.sqlite`)
		const prior_output = new Database(join(temp_dir, 'raw', `Sources_Bible_${prior_date}.tabitha.sqlite`))
		write_schema_version({ db: prior_output, schema: '0.9' })
		prior_output.close(true)

		const plan = await plan_migration('2026-08-29')

		const bible = plan.tasks.find(t => t.id === 'Sources_Bible')!
		expect(bible.changed).toBe(true)
		expect(bible.previous_output_file).toBeUndefined()
		expect(bible.migrate_args).toEqual([`raw/Bible_${prior_date}.tbta.sqlite`])
		expect(bible.output_file).toBe('raw/Sources_Bible_2026-08-29.tabitha.sqlite')
	})

	it('keeps an output whose content version has moved on, since only a schema change forces a rebuild', async () => {
		const prior_date = '2026-08-01'
		touch(`Bible_${prior_date}.tbta.sqlite`)
		const prior_output = new Database(join(temp_dir, 'raw', `Sources_Bible_${prior_date}.tabitha.sqlite`))
		write_schema_version({ db: prior_output, schema: SOURCES_SCHEMA_VERSION })
		prior_output.run(`UPDATE Version SET version = '${SOURCES_SCHEMA_VERSION}.37'`)
		prior_output.close(true)

		const plan = await plan_migration('2026-08-29')

		const bible = plan.tasks.find(t => t.id === 'Sources_Bible')!
		expect(bible.changed).toBe(false)
		expect(bible.output_file).toBe(`raw/Sources_Bible_${prior_date}.tabitha.sqlite`)
	})

	it('fully rebuilds an output whose schema version is newer than the code builds', async () => {
		const prior_date = '2026-08-01'
		touch(`Bible_${prior_date}.tbta.sqlite`)
		const prior_output = new Database(join(temp_dir, 'raw', `Sources_Bible_${prior_date}.tabitha.sqlite`))
		write_schema_version({ db: prior_output, schema: '99.0' })
		prior_output.close(true)

		const plan = await plan_migration('2026-08-29')

		const bible = plan.tasks.find(t => t.id === 'Sources_Bible')!
		expect(bible.changed).toBe(true)
		expect(bible.previous_output_file).toBeUndefined()
	})

	it('fully rebuilds an output with no version at all, such as one built before the Version table', async () => {
		const prior_date = '2026-08-01'
		touch(`Bible_${prior_date}.tbta.sqlite`)
		const prior_output = new Database(join(temp_dir, 'raw', `Sources_Bible_${prior_date}.tabitha.sqlite`))
		prior_output.run('CREATE TABLE Sources (type TEXT)')
		prior_output.close(true)

		const plan = await plan_migration('2026-08-29')

		const bible = plan.tasks.find(t => t.id === 'Sources_Bible')!
		expect(bible.changed).toBe(true)
		expect(bible.previous_output_file).toBeUndefined()
		expect(bible.reason).toContain('has version none')
	})

	it('fully rebuilds a target-language project whose prior output has another schema version, even with its export unchanged', async () => {
		const prior_date = '2026-08-01'
		touch(`English_${prior_date}.tbta.sqlite`)
		const prior_output = new Database(join(temp_dir, 'raw', `Targets_English_${prior_date}.tabitha.sqlite`))
		write_schema_version({ db: prior_output, schema: '0.9' })
		prior_output.close(true)

		const plan = await plan_migration('2026-08-29')

		const english = plan.tasks.find(t => t.id === 'Targets_English')!
		expect(english.changed).toBe(true)
		expect(english.previous_output_file).toBeUndefined()
		expect(english.migrate_args).toEqual([`raw/English_${prior_date}.tbta.sqlite`])
	})

	it('keeps a target-language project on its prior output when the schema version matches', async () => {
		const prior_date = '2026-08-01'
		touch(`English_${prior_date}.tbta.sqlite`)
		touch(`Targets_English_${prior_date}.tabitha.sqlite`)

		const plan = await plan_migration('2026-08-29')

		const english = plan.tasks.find(t => t.id === 'Targets_English')!
		expect(english.changed).toBe(false)
		expect(english.output_file).toBe(`raw/Targets_English_${prior_date}.tabitha.sqlite`)
	})

	it('skips a target-language project individually when it has no raw input yet, without failing the run', async () => {
		const date = '2026-08-29'
		touch(`Bible_${date}.tbta.sqlite`)
		touch(`Sources_Complex_${date}.tabitha.sqlite`)
		// No English (or any other target-language) raw file staged at all -- unlike the old shared
		// Targets database, this must not fail Sources or the other projects' migrations.

		const plan = await plan_migration(date)

		for (const project of ['English', 'Swahili', 'Indonesian', 'Tagalog'] as const) {
			const task = plan.tasks.find(t => t.id === `Targets_${project}`)!
			expect(task.changed).toBe(false)
			expect(task.reason).toBe('no raw input has ever been staged for this task')
		}

		const bible = plan.tasks.find(t => t.id === 'Sources_Bible')!
		expect(bible.changed).toBe(true)
	})

	it('never mistakes Sources_Complex for a prior Sources output', async () => {
		const date = '2026-09-29'
		touch('Bible_2026-07-27.tbta.sqlite')
		touch('Sources_Bible_2026-07-27.tabitha.sqlite')
		touch('Sources_Complex_2026-06-25.tabitha.sqlite')

		const plan = await plan_migration(date)

		const bible = plan.tasks.find(t => t.id === 'Sources_Bible')!
		expect(bible.changed).toBe(false)
		expect(bible.output_file).toBe('raw/Sources_Bible_2026-07-27.tabitha.sqlite')
	})

	it('runs a target-language-only delivery, leaving Sources as it is', async () => {
		const prior_date = '2026-07-31'
		touch(`Bible_${prior_date}.tbta.sqlite`)
		touch(`Sources_Bible_${prior_date}.tabitha.sqlite`)
		touch(`Sources_Complex_${prior_date}.tabitha.sqlite`)
		touch(`Indonesian_${prior_date}.tbta.sqlite`)
		touch(`Targets_Indonesian_${prior_date}.tabitha.sqlite`)

		const date = '2026-10-06'
		touch(`Indonesian_${date}.tbta.sqlite`)

		const plan = await plan_migration(date)

		const bible = plan.tasks.find(t => t.id === 'Sources_Bible')!
		expect(bible.changed).toBe(false)

		const indonesian = plan.tasks.find(t => t.id === 'Targets_Indonesian')!
		expect(indonesian.changed).toBe(true)
		expect(indonesian.previous_output_file).toBe(`raw/Targets_Indonesian_${prior_date}.tabitha.sqlite`)
		expect(indonesian.migrate_args).toEqual([`raw/Indonesian_${date}.tbta.sqlite`])
	})

	it("builds a day's later run on top of that day's latest earlier run", async () => {
		touch('Tagalog_2026-12-04.tbta.sqlite')
		touch('Targets_Tagalog_2026-12-04.tabitha.sqlite')
		touch('Tagalog_2026-12-04-2.tbta.sqlite')
		touch('Targets_Tagalog_2026-12-04-2.tabitha.sqlite')
		touch('Tagalog_2026-12-04-3.tbta.sqlite')

		const plan = await plan_migration('2026-12-04-3')

		const tagalog = plan.tasks.find(t => t.id === 'Targets_Tagalog')!
		expect(tagalog.changed).toBe(true)
		expect(tagalog.previous_output_file).toBe('raw/Targets_Tagalog_2026-12-04-2.tabitha.sqlite')
		expect(tagalog.migrate_args).toEqual(['raw/Tagalog_2026-12-04-3.tbta.sqlite'])
		expect(tagalog.output_file).toBe('raw/Targets_Tagalog_2026-12-04-3.tabitha.sqlite')
	})
})

describe('old_inputs_message', () => {
	it("names a database rebuilt only from an earlier run's export", async () => {
		touch('Tagalog_2026-07-31.tbta.sqlite')
		const prior_output = new Database(join(temp_dir, 'raw', 'Targets_Tagalog_2026-07-31.tabitha.sqlite'))
		write_schema_version({ db: prior_output, schema: '0.9' })
		prior_output.close(true)

		const message = old_inputs_message({ tasks: (await plan_migration('2026-12-04')).tasks })

		expect(message).toContain('Targets_Tagalog')
		expect(message).toContain('Tagalog_2026-07-31.tbta.sqlite')
	})

	it('says nothing when every rebuilt database has a new export', async () => {
		touch('Tagalog_2026-07-31.tbta.sqlite')
		touch('Targets_Tagalog_2026-07-31.tabitha.sqlite')
		touch('Tagalog_2026-12-04.tbta.sqlite')

		const message = old_inputs_message({ tasks: (await plan_migration('2026-12-04')).tasks })

		expect(message).toBeUndefined()
	})
})

describe('examples_rebuild', () => {
	const run = '2026-12-04'

	it('rebuilds for a new source text build, naming it', async () => {
		touch(`Bible_${run}.tbta.sqlite`)

		const rebuild = examples_rebuild({ tasks: (await plan_migration(run)).tasks, new_rules: false })

		expect(rebuild?.reason).toContain('Sources_Bible')
		expect(rebuild?.warning).toBeUndefined()
	})

	it("doesn't rebuild for a new English without newer rules", async () => {
		touch(`English_${run}.tbta.sqlite`)

		const rebuild = examples_rebuild({ tasks: (await plan_migration(run)).tasks, new_rules: false })

		expect(rebuild).toBeUndefined()
	})

	it('rebuilds for newer rules delivered with an English', async () => {
		touch(`English_${run}.tbta.sqlite`)

		const rebuild = examples_rebuild({ tasks: (await plan_migration(run)).tasks, new_rules: true })

		expect(rebuild).toBeDefined()
		expect(rebuild?.warning).toBeUndefined()
	})

	it('warns when newer rules arrive without an English', async () => {
		touch('English_2026-07-31.tbta.sqlite')
		touch('Targets_English_2026-07-31.tabitha.sqlite')

		const rebuild = examples_rebuild({ tasks: (await plan_migration(run)).tasks, new_rules: true })

		expect(rebuild).toBeDefined()
		expect(rebuild?.warning).toBeDefined()
	})
})
