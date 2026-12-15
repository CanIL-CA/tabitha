import { DatabaseSync } from 'node:sqlite'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { SourceText } from '@tabitha/domain'
import type { D1DatabaseSession, R2Bucket } from '@cloudflare/workers-types'
import { list_backups } from './backups'

const MEGABYTE = 1024 * 1024

// 1.3.0 came from a migration; 1.3.1 and 1.3.2 were edits. 1.3.1's file was uploaded again after a
// rerun, so upload order alone would put it first.
const BUCKET_FILES = [
	{ key: 'Ontology_4-6-1.tabitha.sqlite', size: 79 * MEGABYTE, uploaded: new Date('2026-12-15T13:00:00Z') },
	{ key: 'Sources_Bible_1-3-0.tabitha.sqlite', size: 80 * MEGABYTE, uploaded: new Date('2026-12-15T13:01:00Z') },
	{ key: 'Sources_Bible_1-3-1.tabitha.sqlite', size: 80 * MEGABYTE, uploaded: new Date('2026-12-20T13:01:00Z') },
	{ key: 'Sources_Bible_1-3-2.tabitha.sqlite', size: 80 * MEGABYTE, uploaded: new Date('2026-12-18T13:01:00Z') },
	{ key: 'Sources_GrammarIntroduction_1-3-0.tabitha.sqlite', size: 0.7 * MEGABYTE, uploaded: new Date('2026-12-15T13:02:00Z') },
]

const BIBLE_CHANGES = `
	INSERT INTO ChangeBatches VALUES ('2026-12-16T09:00:00.000Z', '1.3.1');
	INSERT INTO ChangeBatches VALUES ('2026-12-17T09:00:00.000Z', '1.3.2');
	INSERT INTO ChangeBatches VALUES (NULL, NULL);
	UPDATE Version SET version = '1.3.2';
`

beforeEach(() => {
	const bucket = {
		list: async ({ prefix = '' }: { prefix?: string } = {}) => ({ objects: BUCKET_FILES.filter(({ key }) => key.startsWith(prefix)) }),
	}
	env.R2_db_backups = bucket as unknown as R2Bucket
})

function create_source_db({ seed = '' }: { seed?: string }): D1DatabaseSession {
	const sqlite = new DatabaseSync(':memory:')
	sqlite.exec(`
		CREATE TABLE ChangeBatches (applied_date TEXT, version TEXT);
		CREATE TABLE Version (version TEXT NOT NULL, ontology_version TEXT);
		INSERT INTO Version VALUES ('1.3.0', '4.6.1');
		${seed}
	`)

	return {
		prepare: (sql: string) => ({
			first: async (column: string) => (sqlite.prepare(sql).get() as Record<string, unknown> | undefined)?.[column] ?? null,
			all: async () => ({ results: sqlite.prepare(sql).all() }),
		}),
	} as unknown as D1DatabaseSession
}

async function list_backups_by_text() {
	const source_db = (text: SourceText) => create_source_db({ seed: text === 'Bible' ? BIBLE_CHANGES : '' })
	const source_texts = await list_backups({ source_db })
	return new Map(source_texts.map(source_text => [source_text.type, source_text]))
}

describe('list_backups', () => {
	it("orders a text's backups by when each version was applied, newest first", async () => {
		const bible = (await list_backups_by_text()).get('Bible')!

		expect(bible.backups.map(({ version, created_at }) => ({ version, created_at }))).toEqual([
			{ version: '1.3.2', created_at: new Date('2026-12-17T09:00:00Z') },
			{ version: '1.3.1', created_at: new Date('2026-12-16T09:00:00Z') },
			{ version: '1.3.0', created_at: new Date('2026-12-15T13:01:00Z') },
		])
	})

	it("gives each text only its own files, and the version and Ontology it's on now", async () => {
		const source_texts = await list_backups_by_text()

		expect(source_texts.get('Bible')).toMatchObject({ current_version: '1.3.2', ontology_version: '4.6.1' })
		expect(source_texts.get('GrammarIntroduction')).toMatchObject({
			current_version: '1.3.0',
			backups: [{ type: 'GrammarIntroduction', version: '1.3.0', url: 'https://db-backups.tabitha.bible/Sources_GrammarIntroduction_1-3-0.tabitha.sqlite' }],
		})
	})

	it("still lists a text that hasn't been backed up yet", async () => {
		expect((await list_backups_by_text()).get('CommunityDevelopmentTexts')).toMatchObject({ current_version: '1.3.0', backups: [] })
	})
})
