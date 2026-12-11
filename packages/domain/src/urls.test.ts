import { describe, expect, test } from 'vitest'
import type { Reference } from '@tabitha/types'
import { curated_example_url, ontology_search_url, source_url } from './urls'

const exodus: Reference = { type: 'Bible', id_primary: 'Exodus', id_secondary: 2, id_tertiary: 3 }
const give = { stem: 'give', sense: 'A', part_of_speech: 'Verb' as const }

const read_url = (url: string) => {
	const { pathname, searchParams } = new URL(url, 'http://localhost')
	return { pathname, params: Object.fromEntries(searchParams) }
}

describe('source_url', () => {
	test('points at the verse in sources', () => {
		expect(source_url({ base_url: 'https://sources.example', reference: exodus })).toBe('https://sources.example/Bible/Exodus/2/3')
	})

	test('is a path within sources when there is no base url', () => {
		expect(source_url({ base_url: '', reference: exodus })).toBe('/Bible/Exodus/2/3')
	})
})

describe('ontology_search_url', () => {
	test('searches for q on the ontology', () => {
		expect(ontology_search_url({ base_url: 'https://ontology.example', q: 'love-A' })).toBe('https://ontology.example/?q=love-A')
	})

	test('has only the filters given', () => {
		expect(read_url(ontology_search_url({ base_url: '', q: 'love', category: 'Verb' })).params).toEqual({ q: 'love', category: 'Verb' })
		expect(read_url(ontology_search_url({ base_url: '', q: 'lov*', scope: 'stems' })).params).toEqual({ q: 'lov*', scope: 'stems' })
	})

	test('encodes a search, so a # wildcard is not read as the fragment', () => {
		expect(read_url(ontology_search_url({ base_url: '', q: 'gr#ce & peace' })).params).toEqual({ q: 'gr#ce & peace' })
	})

	test('is the search page with no search or filters when q is empty', () => {
		expect(ontology_search_url({ base_url: 'https://ontology.example', q: '', scope: 'stems' })).toBe('https://ontology.example/')
	})
})

describe('curated_example_url', () => {
	test('names the concept and the verse', () => {
		expect(read_url(curated_example_url({ base_url: '', concept: give, reference: exodus }))).toEqual({
			pathname: '/protected/concept/curated_example',
			params: { concept: 'give-A-Verb', reference: 'Bible/Exodus/2/3' },
		})
	})

	test('picks out the word when given its entity', () => {
		const url = curated_example_url({ base_url: 'https://ontology.example', concept: give, reference: exodus, entity_id: 0 })
		expect(url.startsWith('https://ontology.example/protected/concept/curated_example?')).toBe(true)
		expect(read_url(url).params.entity).toBe('0')
	})

	test('keeps a name that has a space or other character that needs escaping', () => {
		const samuel: Reference = { type: 'Bible', id_primary: '1 Samuel', id_secondary: 2, id_tertiary: 3 }
		const url = curated_example_url({ base_url: '', concept: { stem: 'cat', sense: 'A', part_of_speech: 'Noun' }, reference: samuel })
		expect(read_url(url).params).toEqual({ concept: 'cat-A-Noun', reference: 'Bible/1 Samuel/2/3' })
	})
})
