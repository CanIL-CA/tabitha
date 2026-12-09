import { describe, expect, it } from 'vitest'
import { parse_concept_submission } from './concept_submission'

const body = {
	stem: 'peace',
	sense: 'A',
	part_of_speech: 'Noun',
	level: '1',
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

	it('rejects a comment that is not text', () => {
		expect(parse_concept_submission({ ...body, comment: 42 })).toEqual({ problem: 'comment must be text' })
	})
})
