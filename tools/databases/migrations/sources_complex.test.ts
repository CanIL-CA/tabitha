import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { tbta_utils_inputs } from './sources_complex'

let original_cwd: string
let temp_dir: string

beforeEach(() => {
	original_cwd = process.cwd()
	temp_dir = mkdtempSync(join(tmpdir(), 'tabitha-sources-complex-test-'))
	mkdirSync(join(temp_dir, 'raw'))
	process.chdir(temp_dir)
})

afterEach(() => {
	process.chdir(original_cwd)
	rmSync(temp_dir, { recursive: true, force: true })
})

function touch(name: string) {
	writeFileSync(join(temp_dir, 'raw', name), 'fixture content')
}

describe('tbta_utils_inputs', () => {
	it('uses an older English when the delivery had only a Bible and Sample', () => {
		touch('English_2026-11-19.tbta.sqlite')
		touch('Bible_2026-11-19.tbta.sqlite')
		touch('Bible_2026-12-10.tbta.sqlite')
		touch('Sample_2026-07-31.tbta.sqlite')
		touch('Sample_2026-12-10.tbta.sqlite')

		expect(tbta_utils_inputs({ run: '2026-12-10' })).toEqual({
			English: 'raw/English_2026-11-19.tbta.sqlite',
			Bible: 'raw/Bible_2026-12-10.tbta.sqlite',
			Sample: 'raw/Sample_2026-12-10.tbta.sqlite',
		})
	})

	it('takes the later of two runs on one day', () => {
		touch('English_2026-12-04.tbta.sqlite')
		touch('English_2026-12-04-2.tbta.sqlite')
		touch('Bible_2026-12-04.tbta.sqlite')
		touch('Sample_2026-12-04.tbta.sqlite')

		expect(tbta_utils_inputs({ run: '2026-12-04-2' }).English).toBe('raw/English_2026-12-04-2.tbta.sqlite')
	})

	it('names every input raw/ is missing', () => {
		touch('Bible_2026-12-10.tbta.sqlite')

		expect(() => tbta_utils_inputs({ run: '2026-12-10' })).toThrow(/English, Sample/)
	})
})
