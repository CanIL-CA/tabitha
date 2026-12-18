import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import Database from 'bun:sqlite'
import { old_inputs_message, plan_migration } from './plan'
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
	write_schema_version({ db: output, schema: TARGETS_SCHEMA_VERSION })
	output.close(true)
}

describe('plan_migration', () => {
	it('does a full build on a first run (no prior outputs), skipping projects with nothing staged', async () => {
		const date = '2026-08-29'
		touch(`English_${date}.tbta.sqlite`)

		const plan = await plan_migration(date)

		// Only English has a raw file staged -- its task does a full build; the other target-language
		// projects have nothing to build from yet and are skipped individually, not treated as errors.
		const targets_english = plan.tasks.find(t => t.id === 'Targets_English')!
		expect(targets_english.changed).toBe(true)
		expect(targets_english.previous_output_file).toBeUndefined()
		expect(targets_english.migrate_args).toEqual([`raw/English_${date}.tbta.sqlite`])
		expect(targets_english.output_file).toBe(`raw/Targets_English_${date}.tabitha.sqlite`)

		for (const project of ['Swahili', 'Indonesian', 'Tagalog'] as const) {
			const task = plan.tasks.find(t => t.id === `Targets_${project}`)!
			expect(task.changed).toBe(false)
			expect(task.reason).toBe('no raw input has ever been staged for this task')
		}
	})

	it('skips a task entirely when none of its inputs changed', async () => {
		const prior_date = '2026-08-01'
		touch(`English_${prior_date}.tbta.sqlite`)
		touch(`Targets_English_${prior_date}.tabitha.sqlite`)

		const date = '2026-08-29'
		touch(`Indonesian_${date}.tbta.sqlite`) // only Indonesian has something new

		const plan = await plan_migration(date)

		const english = plan.tasks.find(t => t.id === 'Targets_English')!
		expect(english.changed).toBe(false)
		expect(english.reason).toContain('no inputs changed')
		expect(english.output_file).toBe(`raw/Targets_English_${prior_date}.tabitha.sqlite`)
		expect(english.migrate_args).toEqual([])
	})

	it('copies forward and reprocesses the changed input, keeping an unchanged project on its own prior output', async () => {
		const prior_date = '2026-07-31'
		touch(`English_${prior_date}.tbta.sqlite`)
		touch(`Targets_English_${prior_date}.tabitha.sqlite`)
		touch(`Indonesian_${prior_date}.tbta.sqlite`)
		touch(`Targets_Indonesian_${prior_date}.tabitha.sqlite`)

		const date = '2026-10-06'
		touch(`Indonesian_${date}.tbta.sqlite`)

		const plan = await plan_migration(date)

		const indonesian = plan.tasks.find(t => t.id === 'Targets_Indonesian')!
		expect(indonesian.changed).toBe(true)
		expect(indonesian.previous_output_file).toBe(`raw/Targets_Indonesian_${prior_date}.tabitha.sqlite`)
		expect(indonesian.output_file).toBe(`raw/Targets_Indonesian_${date}.tabitha.sqlite`)
		expect(indonesian.migrate_args).toEqual([`raw/Indonesian_${date}.tbta.sqlite`])

		const english = plan.tasks.find(t => t.id === 'Targets_English')!
		expect(english.changed).toBe(false)
		expect(english.output_file).toBe(`raw/Targets_English_${prior_date}.tabitha.sqlite`)
	})

	it('fully rebuilds a project whose prior output has another schema version, even with its export unchanged', async () => {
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
		expect(english.output_file).toBe('raw/Targets_English_2026-08-29.tabitha.sqlite')
	})

	it('keeps a project on its prior output when the schema version matches', async () => {
		const prior_date = '2026-08-01'
		touch(`English_${prior_date}.tbta.sqlite`)
		touch(`Targets_English_${prior_date}.tabitha.sqlite`)

		const plan = await plan_migration('2026-08-29')

		const english = plan.tasks.find(t => t.id === 'Targets_English')!
		expect(english.changed).toBe(false)
		expect(english.output_file).toBe(`raw/Targets_English_${prior_date}.tabitha.sqlite`)
	})

	it('keeps an output whose content version has moved on, since only a schema change forces a rebuild', async () => {
		const prior_date = '2026-08-01'
		touch(`English_${prior_date}.tbta.sqlite`)
		const prior_output = new Database(join(temp_dir, 'raw', `Targets_English_${prior_date}.tabitha.sqlite`))
		write_schema_version({ db: prior_output, schema: TARGETS_SCHEMA_VERSION })
		prior_output.run(`UPDATE Version SET version = '${TARGETS_SCHEMA_VERSION}.37'`)
		prior_output.close(true)

		const plan = await plan_migration('2026-08-29')

		const english = plan.tasks.find(t => t.id === 'Targets_English')!
		expect(english.changed).toBe(false)
		expect(english.output_file).toBe(`raw/Targets_English_${prior_date}.tabitha.sqlite`)
	})

	it('fully rebuilds an output whose schema version is newer than the code builds', async () => {
		const prior_date = '2026-08-01'
		touch(`English_${prior_date}.tbta.sqlite`)
		const prior_output = new Database(join(temp_dir, 'raw', `Targets_English_${prior_date}.tabitha.sqlite`))
		write_schema_version({ db: prior_output, schema: '99.0' })
		prior_output.close(true)

		const plan = await plan_migration('2026-08-29')

		const english = plan.tasks.find(t => t.id === 'Targets_English')!
		expect(english.changed).toBe(true)
		expect(english.previous_output_file).toBeUndefined()
	})

	it('fully rebuilds an output with no version at all, such as one built before the Version table', async () => {
		const prior_date = '2026-08-01'
		touch(`English_${prior_date}.tbta.sqlite`)
		const prior_output = new Database(join(temp_dir, 'raw', `Targets_English_${prior_date}.tabitha.sqlite`))
		prior_output.run('CREATE TABLE Text (book TEXT)')
		prior_output.close(true)

		const plan = await plan_migration('2026-08-29')

		const english = plan.tasks.find(t => t.id === 'Targets_English')!
		expect(english.changed).toBe(true)
		expect(english.previous_output_file).toBeUndefined()
		expect(english.reason).toContain('has version none')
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
