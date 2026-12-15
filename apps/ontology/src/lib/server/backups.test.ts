import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { D1DatabaseSession, R2Bucket } from '@cloudflare/workers-types'
import { list_backups } from './backups'

const MEGABYTE = 1024 * 1024

// The bucket the Ontology shares with Sources, whose files are the most recently uploaded.
const BUCKET_FILES = [
	{ key: 'Ontology_4-6-0.tabitha.sqlite', size: 79 * MEGABYTE, uploaded: new Date('2026-12-10T13:00:00Z') },
	{ key: 'Ontology_4-6-1.tabitha.sqlite', size: 79 * MEGABYTE, uploaded: new Date('2026-12-15T13:00:00Z') },
	{ key: 'Sources_Bible_1-3-0.tabitha.sqlite', size: 80 * MEGABYTE, uploaded: new Date('2026-12-15T13:01:00Z') },
]

beforeEach(() => {
	const bucket = {
		list: async ({ prefix = '' }: { prefix?: string } = {}) => ({ objects: BUCKET_FILES.filter(({ key }) => key.startsWith(prefix)) }),
	}
	env.R2_db_backups = bucket as unknown as R2Bucket
})

function create_ontology_db({ version }: { version: string }): D1DatabaseSession {
	const sqlite = new DatabaseSync(':memory:')
	sqlite.exec(`
		CREATE TABLE Version (version TEXT);
		CREATE TABLE Changes (id INTEGER PRIMARY KEY, version TEXT);
		CREATE TABLE Change_Events (id INTEGER PRIMARY KEY, change_id INTEGER, event TEXT, date TEXT);
		INSERT INTO Version VALUES ('${version}');
	`)

	const statement = ({ sql, params }: { sql: string, params: SQLInputValue[] }) => ({
		bind: (...bound: SQLInputValue[]) => statement({ sql, params: bound }),
		first: async (column?: string) => {
			const row = sqlite.prepare(sql).get(...params) as Record<string, unknown> | undefined
			return (column && row ? row[column] : row) ?? null
		},
	})

	return { prepare: (sql: string) => statement({ sql, params: [] }) } as unknown as D1DatabaseSession
}

describe('list_backups', () => {
	it("lists only Ontology backups, newest first, since TBTA's updater installs the first one", async () => {
		const { backups } = await list_backups(create_ontology_db({ version: '4.6.1' }))

		expect(backups.map(({ version, url }) => ({ version, url }))).toEqual([
			{ version: '4.6.1', url: 'https://db-backups.tabitha.bible/Ontology_4-6-1.tabitha.sqlite' },
			{ version: '4.6.0', url: 'https://db-backups.tabitha.bible/Ontology_4-6-0.tabitha.sqlite' },
		])
	})

	it('is pending only until the live version has been backed up', async () => {
		expect((await list_backups(create_ontology_db({ version: '4.6.1' }))).pending).toBe(false)
		expect((await list_backups(create_ontology_db({ version: '4.6.2' }))).pending).toBe(true)
	})
})
