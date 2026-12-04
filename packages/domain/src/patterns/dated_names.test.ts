import { describe, expect, test } from 'vitest'
import { parse_dated_name, run_name, sort_by_run } from './dated_names'

describe('parse_dated_name', () => {
	test('reads a first run, its family and extension', () => {
		expect(parse_dated_name('Targets_Tagalog_2026-12-04.tabitha.sqlite')).toEqual({ family: 'Targets_Tagalog', run: '2026-12-04', date: '2026-12-04', sequence: 1, extension: 'tabitha.sqlite' })
	})

	test("reads a day's later run, as a D1 database name with no extension", () => {
		expect(parse_dated_name('Targets_Tagalog_2026-12-04-2')).toEqual({ family: 'Targets_Tagalog', run: '2026-12-04-2', date: '2026-12-04', sequence: 2, extension: undefined })
	})

	test('keeps a family that itself has underscores and digits', () => {
		expect(parse_dated_name('Ontology_9494_2026-09-29.tabitha.sqlite.sql')?.family).toBe('Ontology_9494')
	})

	test('rejects undated names', () => {
		expect(parse_dated_name('Ontology_3-0-9533_fixture.tabitha.sqlite.sql')).toBeUndefined()
		expect(parse_dated_name('Auth')).toBeUndefined()
	})
})

describe('run_name', () => {
	test("leaves a day's first run unnumbered", () => {
		expect(run_name({ date: '2026-12-04', sequence: 1 })).toBe('2026-12-04')
		expect(run_name({ date: '2026-12-04', sequence: 2 })).toBe('2026-12-04-2')
	})
})

describe('sort_by_run', () => {
	test("puts a day's numbered runs after its first, in numeric order", () => {
		const names = ['X_2026-12-04-10.sql', 'X_2026-12-05.sql', 'X_2026-12-04-2.sql', 'X_2026-12-04.sql', 'X_2026-07-31.sql']
		expect(sort_by_run(names)).toEqual(['X_2026-07-31.sql', 'X_2026-12-04.sql', 'X_2026-12-04-2.sql', 'X_2026-12-04-10.sql', 'X_2026-12-05.sql'])
	})
})
