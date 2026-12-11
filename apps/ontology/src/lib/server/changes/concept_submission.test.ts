import { describe, expect, it } from 'vitest'
import { parse_concept_submission } from './concept_submission'

const body = {
	stem: 'peace',
	sense: 'A',
	part_of_speech: 'Noun',
	level: 1,
	gloss: 'a state of calm',
	brief_gloss: '',
	curated_examples: '',
	categories: [],
}

describe('parse_concept_submission', () => {
	it("keeps the suggester's comment", () => {
		expect(parse_concept_submission({ ...body, comment: 'Needed for Luke 2:14' })).toEqual({ ...body, comment: 'Needed for Luke 2:14' })
	})

	it('leaves the comment out when none is sent', () => {
		expect(parse_concept_submission(body)).not.toHaveProperty('comment')
	})

	it('rejects a level that is not a whole number', () => {
		expect(parse_concept_submission({ ...body, level: '1' })).toEqual({ problem: 'level must be a whole number' })
		expect(parse_concept_submission({ ...body, level: 1.5 })).toEqual({ problem: 'level must be a whole number' })
	})

	it('rejects a comment that is not text', () => {
		expect(parse_concept_submission({ ...body, comment: 42 })).toEqual({ problem: 'comment must be text' })
	})

	describe('how-to entry', () => {
		const how_to = { structure: "X is the father of Y's wife", pairing: 'father-in-law', explication: '', notes: '' }

		it('keeps a how-to entry sent with the concept', () => {
			expect(parse_concept_submission({ ...body, how_to })).toEqual({ ...body, how_to })
		})

		it('leaves the how-to entry out when none is sent', () => {
			expect(parse_concept_submission(body)).not.toHaveProperty('how_to')
		})

		it('drops fields a how-to entry made on this page has no use for', () => {
			expect(parse_concept_submission({ ...body, how_to: { ...how_to, stem: 'other', sense: 'B' } })).toEqual({ ...body, how_to })
		})

		it('rejects a how-to entry that is not an object', () => {
			expect(parse_concept_submission({ ...body, how_to: 'father-in-law' })).toHaveProperty('problem')
		})

		it('rejects a how-to entry with a field that is not text', () => {
			expect(parse_concept_submission({ ...body, how_to: { ...how_to, notes: null } })).toHaveProperty('problem')
		})
	})
})
