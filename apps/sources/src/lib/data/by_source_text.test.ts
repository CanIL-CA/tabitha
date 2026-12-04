import { describe, expect, it } from 'vitest'
import type { D1DatabaseSession } from '@cloudflare/workers-types'
import type { Reference } from '@tabitha/types'
import type { SourceText } from '@tabitha/domain'
import { lookup_by_source_text } from './by_source_text'

// A fake database is just the text it holds, so a lookup's answer shows which database answered
type FakeDb = { text: SourceText }
const source_db = (text: SourceText) => ({ text }) as FakeDb as unknown as D1DatabaseSession

function verse(path: string): Reference {
	const [type, id_primary, id_secondary, id_tertiary] = path.split('/')
	return { type, id_primary, id_secondary: Number(id_secondary), id_tertiary: Number(id_tertiary) }
}

const answer_from_db = async ({ db, references }: { db: D1DatabaseSession, references: Reference[] }) =>
	references.map(reference => `${(db as unknown as FakeDb).text} answered ${reference.id_primary} ${reference.id_tertiary}`)

describe('lookup_by_source_text', () => {
	it("answers each reference from its own text's database, in request order", async () => {
		const references = ['Bible/Genesis/1/1', 'GrammarIntroduction/Nouns/1/1', 'Bible/Genesis/1/2'].map(verse)

		const results = await lookup_by_source_text({ references, source_db, lookup: answer_from_db, fallback: () => 'fallback' })

		expect(results).toEqual([
			'Bible answered Genesis 1',
			'GrammarIntroduction answered Nouns 1',
			'Bible answered Genesis 2',
		])
	})

	it('matches the type in any casing', async () => {
		const results = await lookup_by_source_text({ references: [verse('bible/Genesis/1/1')], source_db, lookup: answer_from_db, fallback: () => 'fallback' })

		expect(results).toEqual(['Bible answered Genesis 1'])
	})

	it('gives a reference to an unknown text the fallback, without failing the others', async () => {
		const references = ['MissionsDocuments/Letters/1/1', 'Bible/Genesis/1/1'].map(verse)

		const results = await lookup_by_source_text({ references, source_db, lookup: answer_from_db, fallback: reference => `no ${reference.type}` })

		expect(results).toEqual(['no MissionsDocuments', 'Bible answered Genesis 1'])
	})

	it('answers an empty request with no results', async () => {
		expect(await lookup_by_source_text({ references: [], source_db, lookup: answer_from_db, fallback: () => 'fallback' })).toEqual([])
	})
})
