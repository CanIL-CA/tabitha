import { describe, expect, it } from 'bun:test'
import { dropped_files, stale_files } from './r2_sync'

describe('stale_files', () => {
	it('picks everything older than the latest runs to keep', () => {
		const filenames = ['Bible_2026-06-25.tbta.sqlite', 'Bible_2026-12-10.tbta.sqlite', 'Bible_2026-07-27.tbta.sqlite', 'Bible_2026-11-19.tbta.sqlite']

		expect(stale_files({ filenames, keep: 2 }).toSorted()).toEqual(['Bible_2026-06-25.tbta.sqlite', 'Bible_2026-07-27.tbta.sqlite'])
	})

	it("counts a day's second run as newer than its first", () => {
		const filenames = ['Sources_Bible_2026-12-04-2.tabitha.sqlite', 'Sources_Bible_2026-12-04.tabitha.sqlite']

		expect(stale_files({ filenames, keep: 1 })).toEqual(['Sources_Bible_2026-12-04.tabitha.sqlite'])
	})

	it('counts each database on its own, even when names share a first word', () => {
		const filenames = [
			'Sources_2026-11-19.tabitha.sqlite',
			'Sources_Bible_2026-11-30.tabitha.sqlite',
			'Sources_Bible_2026-12-10.tabitha.sqlite',
			'Sources_GrammarIntroduction_2026-11-30.tabitha.sqlite',
		]

		expect(stale_files({ filenames, keep: 1 })).toEqual(['Sources_Bible_2026-11-30.tabitha.sqlite'])
	})

	it('never picks a file without a date, such as the pinned Ontology fixture', () => {
		const filenames = ['Ontology_3-0-9533_fixture.tabitha.sqlite.sql', 'Ontology_4-6-1_fixture.tabitha.sqlite.sql']

		expect(stale_files({ filenames, keep: 1 })).toEqual([])
	})
})

describe('dropped_files', () => {
	it('finds files any earlier manifest listed and the current one does not', () => {
		const current = { raw: ['Bible_2026-12-10.tbta.sqlite'], snapshots: [] }
		const previous = [
			{ raw: ['Bible_2026-11-19.tbta.sqlite', 'Bible_2026-12-10.tbta.sqlite'], snapshots: ['Sources_2026-11-19.tabitha.sqlite.sql'] },
			{ raw: ['Bible_2026-06-25.tbta.sqlite', 'Bible_2026-11-19.tbta.sqlite'], snapshots: ['Sources_2026-11-19.tabitha.sqlite.sql'] },
		]

		expect(dropped_files({ current, previous })).toEqual([
			{ dir: 'raw', filename: 'Bible_2026-06-25.tbta.sqlite' },
			{ dir: 'raw', filename: 'Bible_2026-11-19.tbta.sqlite' },
			{ dir: 'snapshots', filename: 'Sources_2026-11-19.tabitha.sqlite.sql' },
		])
	})

	it('leaves out a file that was dropped and later listed again', () => {
		const current = { raw: ['Ontology_9494_2026-06-25.tabitha.sqlite'], snapshots: [] }
		const previous = [
			{ raw: [], snapshots: [] },
			{ raw: ['Ontology_9494_2026-06-25.tabitha.sqlite'], snapshots: [] },
		]

		expect(dropped_files({ current, previous })).toEqual([])
	})

	it('finds nothing when files have only been added', () => {
		const current = { raw: ['Bible_2026-11-19.tbta.sqlite', 'Bible_2026-12-10.tbta.sqlite'], snapshots: [] }
		const previous = [{ raw: ['Bible_2026-11-19.tbta.sqlite'], snapshots: [] }]

		expect(dropped_files({ current, previous })).toEqual([])
	})
})
