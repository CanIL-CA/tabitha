import { describe, expect, it } from 'vitest'
import { merge_how_to_results } from './ontology'
import type { Concept, HowToHint } from '#lib/types.js'

function concept({ stem = 'baby', sense = 'A', part_of_speech = 'Noun' as Concept['part_of_speech'] } = {}): Concept {
	return {
		id: `${stem}-${sense}-${part_of_speech}`,
		stem,
		sense,
		part_of_speech,
		level: '1',
		categorization: '',
		examples: '',
		gloss: 'a very young child',
		brief_gloss: '',
		occurrences: 3,
		categories: [],
		curated_examples: [],
		curated_examples_raw: '',
		status: 'in ontology',
		how_to_hints: [],
		pending_changes: [],
	}
}

function hint({ stem = 'baby', sense = 'A', part_of_speech = 'Noun' }: Partial<HowToHint> = {}): HowToHint {
	return {
		id: 1,
		stem,
		sense,
		part_of_speech,
		structure: 'structure',
		pairing: 'pairing',
		explication: 'explication',
		notes: '',
	}
}

describe('merge_how_to_results', () => {
	it('returns the concepts unchanged when there are no how-to results', () => {
		const concepts = [concept()]

		expect(merge_how_to_results({ concepts, how_to_results: [] })).toEqual(concepts)
	})

	it('attaches a how-to hint to the concept with the same stem, sense and part of speech', () => {
		const matching = hint()

		const [merged] = merge_how_to_results({ concepts: [concept()], how_to_results: [matching] })

		expect(merged.how_to_hints).toEqual([matching])
	})

	it('attaches several hints for one concept in order', () => {
		const first = hint()
		const second = { ...hint(), explication: 'another' }

		const [merged] = merge_how_to_results({ concepts: [concept()], how_to_results: [first, second] })

		expect(merged.how_to_hints).toEqual([first, second])
	})

	it('does not attach a hint that differs in sense or part of speech', () => {
		const merged = merge_how_to_results({
			concepts: [concept()],
			how_to_results: [hint({ sense: 'B' }), hint({ part_of_speech: 'Verb' })],
		})

		expect(merged[0].how_to_hints).toEqual([])
		expect(merged).toHaveLength(3)
	})

	it('adds a "not in the Ontology" placeholder concept for a hint that matches none', () => {
		const orphan = hint({ stem: 'swaddle', sense: 'A', part_of_speech: 'Verb' })

		const merged = merge_how_to_results({ concepts: [concept()], how_to_results: [orphan] })

		expect(merged).toHaveLength(2)
		expect(merged[1]).toMatchObject({
			id: 'swaddle-A-Verb',
			stem: 'swaddle',
			sense: 'A',
			part_of_speech: 'Verb',
			level: 'N/A',
			status: 'not used',
			gloss: 'NOT IN THE ONTOLOGY, but suggestions are available',
			occurrences: 0,
			categories: [],
			pending_changes: [],
			how_to_hints: [orphan],
		})
	})

	it('groups several hints for the same missing concept under one placeholder', () => {
		const orphan = hint({ stem: 'swaddle', part_of_speech: 'Verb' })
		const another = { ...orphan, explication: 'another' }

		const merged = merge_how_to_results({ concepts: [], how_to_results: [orphan, another] })

		expect(merged).toHaveLength(1)
		expect(merged[0].how_to_hints).toEqual([orphan, another])
	})
})
