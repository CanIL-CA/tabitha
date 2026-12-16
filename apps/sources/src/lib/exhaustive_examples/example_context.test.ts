import { beforeEach, describe, expect, it } from 'vitest'
import type { ConceptKey, EncodingEntity, EncodingEntityCategory, PairingType, PartOfSpeech } from '@tabitha/types'
import { encoding_warnings, find_word_context } from './example_context'

type Features = Record<string, string>

// A hand-built encoding keeps each test about one context argument. Only the boundary values ('{', '(', ...),
// the categories, the concepts and the named features matter to find_word_context.
function entity({ category, value, features = {} }: { category: EncodingEntityCategory, value: string, features?: Features }): EncodingEntity {
	return {
		category,
		category_abbr: '',
		value,
		feature_codes: '',
		features: Object.entries(features).map(([name, feature_value]) => ({ name, value: feature_value })),
		noun_list_index: null,
		concept: null,
		pairing_concept: null,
		pairing_type: null,
	}
}

function word({ category, stem, features }: { category: PartOfSpeech, stem: string, features?: Features }): EncodingEntity {
	return { ...entity({ category, value: stem, features }), concept: { stem, sense: 'A', part_of_speech: category } }
}

// The complex version of a verse is partially generated, so its entities are target entities: they carry
// the target text and have no pairing fields.
function target_word({ category, stem, target, features }: { category: PartOfSpeech, stem: string, target: string, features?: Features }): EncodingEntity {
	const { category_abbr, value, feature_codes, features: entity_features, noun_list_index, concept } = word({ category, stem, features })
	return { category, category_abbr, value, feature_codes, features: entity_features, noun_list_index, concept, target }
}

function paired_word({ category, stem, pairing_stem, pairing_type = 'simple-complex' }: { category: PartOfSpeech, stem: string, pairing_stem: string, pairing_type?: PairingType }): EncodingEntity {
	return {
		...word({ category, stem }),
		pairing_concept: { stem: pairing_stem, sense: 'A', part_of_speech: category },
		pairing_type,
	}
}

const main_clause = (features?: Features) => entity({ category: 'Clause', value: '{', features })
const sub_clause = (features?: Features) => entity({ category: 'Clause', value: '[', features })
const close_main_clause = () => entity({ category: '', value: '}' })
const close_sub_clause = () => entity({ category: '', value: ']' })
const noun_phrase = (features?: Features) => entity({ category: 'Noun Phrase', value: '(', features })
const verb_phrase = (features?: Features) => entity({ category: 'Verb Phrase', value: '(', features })
const adjective_phrase = (features?: Features) => entity({ category: 'Adjective Phrase', value: '(', features })
const adverb_phrase = (features?: Features) => entity({ category: 'Adverb Phrase', value: '(', features })
const close_phrase = () => entity({ category: '', value: ')' })

const not_complex = () => false

function contexts_of({ stem, source_entities, is_complex = not_complex }: { stem: string, source_entities: EncodingEntity[], is_complex?: (concept: ConceptKey) => boolean }) {
	const entity_index = source_entities.findIndex(({ value }) => value === stem)
	return find_word_context({ entity_index, source_entities, is_complex })
}

beforeEach(() => {
	encoding_warnings.length = 0
})

describe('find_word_context', () => {
	it('finds nothing for an entity without a concept', () => {
		const source_entities = [main_clause(), noun_phrase(), word({ category: 'Noun', stem: 'God' }), close_phrase(), close_main_clause()]

		expect(find_word_context({ entity_index: 1, source_entities, is_complex: not_complex })).toEqual([])
	})

	describe('nouns', () => {
		it("takes its role and verb from the noun's phrase", () => {
			const source_entities = [
				main_clause(),
				noun_phrase({ 'Semantic Role': 'Most Agent-like' }), word({ category: 'Noun', stem: 'John' }), close_phrase(),
				verb_phrase(), word({ category: 'Verb', stem: 'walk' }), close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'John', source_entities })).toEqual([
				[{ stem: 'John', sense: 'A', part_of_speech: 'Noun' }, { Verb: 'walk-A', Role: 'Agent' }],
			])
		})

		it('has no role when the clause has no verb', () => {
			const source_entities = [main_clause(), noun_phrase(), word({ category: 'Noun', stem: 'John' }), close_phrase(), close_main_clause()]

			expect(contexts_of({ stem: 'John', source_entities })[0][1]).toEqual({ Role: 'No Role' })
		})

		it('records the adposition in front of it', () => {
			const source_entities = [
				main_clause(),
				noun_phrase({ 'Semantic Role': 'Not Applicable' }), word({ category: 'Adposition', stem: 'in' }), word({ category: 'Noun', stem: 'Moab' }), close_phrase(),
				verb_phrase(), word({ category: 'Verb', stem: 'live' }), close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'Moab', source_entities })[0][1]).toEqual({ Verb: 'live-A', Role: 'Oblique', Adposition: 'in-A' })
		})

		it('records the noun it is in when its phrase sits inside another noun phrase', () => {
			const source_entities = [
				main_clause(),
				noun_phrase(), word({ category: 'Noun', stem: 'house' }),
				noun_phrase(), word({ category: 'Noun', stem: 'John' }), close_phrase(),
				close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'John', source_entities })[0][1]).toEqual({ 'Outer Noun': 'house-A', Role: 'No Role' })
		})

		it('throws when it is not inside a phrase', () => {
			const source_entities = [main_clause(), word({ category: 'Noun', stem: 'John' }), close_main_clause()]

			expect(() => contexts_of({ stem: 'John', source_entities })).toThrow('Noun not in a phrase')
		})
	})

	describe('verbs', () => {
		it('records its polarity, the clause topic and each noun phrase argument by its role', () => {
			const source_entities = [
				main_clause({ 'Topic NP': 'Most Agent-like' }),
				noun_phrase({ 'Semantic Role': 'Most Agent-like' }), word({ category: 'Noun', stem: 'John' }), close_phrase(),
				verb_phrase(), word({ category: 'Verb', stem: 'hit', features: { Polarity: 'Affirmative' } }), close_phrase(),
				noun_phrase({ 'Semantic Role': 'Most Patient-like' }), word({ category: 'Noun', stem: 'Moab' }), close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'hit', source_entities })[0][1]).toEqual({
				'Topic NP': 'Agent',
				Polarity: 'Affirmative',
				Agent: 'John-A',
				Patient: 'Moab-A',
			})
		})

		it('leaves out a noun phrase whose role is oblique', () => {
			const source_entities = [
				main_clause(),
				verb_phrase(), word({ category: 'Verb', stem: 'live' }), close_phrase(),
				noun_phrase({ 'Semantic Role': 'Not Applicable' }), word({ category: 'Noun', stem: 'Moab' }), close_phrase(),
				close_main_clause(),
			]

			expect(Object.keys(contexts_of({ stem: 'live', source_entities })[0][1])).toEqual(['Topic NP', 'Polarity'])
		})

		it('records a predicate adjective', () => {
			const source_entities = [
				main_clause(),
				verb_phrase(), word({ category: 'Verb', stem: 'be' }), close_phrase(),
				adjective_phrase({ Usage: 'Predicative' }), word({ category: 'Adjective', stem: 'happy' }), close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'be', source_entities })[0][1]).toMatchObject({ 'Predicate Adjective': 'happy-A' })
		})

		it('records a propositional patient clause by its verb', () => {
			const source_entities = [
				main_clause(),
				verb_phrase(), word({ category: 'Verb', stem: 'say' }), close_phrase(),
				sub_clause({ Type: 'Patient (Object Complement)' }),
				verb_phrase(), word({ category: 'Verb', stem: 'go' }), close_phrase(),
				close_sub_clause(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'say', source_entities })[0][1]).toMatchObject({ 'Propositional Patient': '[go-A]' })
		})

		it('throws when it is not inside a clause', () => {
			const source_entities = [verb_phrase(), word({ category: 'Verb', stem: 'go' }), close_phrase()]

			expect(() => contexts_of({ stem: 'go', source_entities })).toThrow('no containing clause')
		})

		it('records an empty argument and a warning when a noun phrase has no head noun', () => {
			const source_entities = [
				main_clause(),
				noun_phrase({ 'Semantic Role': 'Most Agent-like' }), close_phrase(),
				verb_phrase(), word({ category: 'Verb', stem: 'go' }), close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'go', source_entities })[0][1]).toMatchObject({ Agent: '' })
			expect(encoding_warnings).toEqual(['Invalid semantic encoding - missing head Noun,Phrasal in Noun Phrase'])
		})
	})

	describe('adjectives', () => {
		it('records the noun an attributive adjective modifies', () => {
			const source_entities = [
				main_clause(),
				noun_phrase(),
				adjective_phrase({ Usage: 'Attributive' }), word({ category: 'Adjective', stem: 'big', features: { Degree: 'Positive' } }), close_phrase(),
				word({ category: 'Noun', stem: 'house' }),
				close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'big', source_entities })[0][1]).toEqual({ Degree: 'Positive', Usage: 'Attributive', 'Modified Noun': 'house-A' })
		})

		it('records the verb and agent of a predicate adjective', () => {
			const source_entities = [
				main_clause(),
				noun_phrase({ 'Semantic Role': 'Most Agent-like' }), word({ category: 'Noun', stem: 'John' }), close_phrase(),
				verb_phrase(), word({ category: 'Verb', stem: 'be' }), close_phrase(),
				adjective_phrase({ Usage: 'Predicative' }), word({ category: 'Adjective', stem: 'happy', features: { Degree: 'Positive' } }), close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'happy', source_entities })[0][1]).toEqual({ Degree: 'Positive', Usage: 'Predicative', Verb: 'be-A', Agent: 'John-A' })
		})
	})

	describe('adverbs', () => {
		it('records its degree and the verb it modifies', () => {
			const source_entities = [
				main_clause(),
				verb_phrase(), word({ category: 'Verb', stem: 'run' }), close_phrase(),
				adverb_phrase(), word({ category: 'Adverb', stem: 'quickly', features: { Degree: 'Intensified' } }), close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'quickly', source_entities })[0][1]).toEqual({ Degree: 'Intensified', Verb: 'run-A' })
		})
	})

	describe('adpositions', () => {
		it('records the head word of its phrase and the verb', () => {
			const source_entities = [
				main_clause(),
				noun_phrase(), word({ category: 'Adposition', stem: 'in' }), word({ category: 'Noun', stem: 'Moab' }), close_phrase(),
				verb_phrase(), word({ category: 'Verb', stem: 'live' }), close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'in', source_entities })[0][1]).toEqual({ Noun: 'Moab-A', Verb: 'live-A' })
		})

		it('has no arguments outside a phrase', () => {
			const source_entities = [main_clause(), word({ category: 'Adposition', stem: 'in' }), close_main_clause()]

			expect(contexts_of({ stem: 'in', source_entities })[0][1]).toEqual({})
		})
	})

	describe('target-language entities', () => {
		it('finds the same context as for a source entity', () => {
			const source_entities = [
				main_clause(),
				noun_phrase({ 'Semantic Role': 'Most Agent-like' }), target_word({ category: 'Noun', stem: 'John', target: 'Yohanes' }), close_phrase(),
				verb_phrase(), target_word({ category: 'Verb', stem: 'walk', target: 'berjalan' }), close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'John', source_entities })).toEqual([
				[{ stem: 'John', sense: 'A', part_of_speech: 'Noun' }, { Verb: 'walk-A', Role: 'Agent' }],
			])
		})

		it('names a target noun argument by its concept', () => {
			const source_entities = [
				main_clause(),
				noun_phrase({ 'Semantic Role': 'Most Agent-like' }), target_word({ category: 'Noun', stem: 'John', target: 'Yohanes' }), close_phrase(),
				verb_phrase(), target_word({ category: 'Verb', stem: 'walk', target: 'berjalan' }), close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'walk', source_entities })[0][1]).toMatchObject({ Agent: 'John-A' })
		})
	})

	describe('pairings', () => {
		it('names a paired argument by the whole pairing', () => {
			const source_entities = [
				main_clause(),
				noun_phrase({ 'Semantic Role': 'Most Agent-like' }), paired_word({ category: 'Noun', stem: 'follower', pairing_stem: 'disciple' }), close_phrase(),
				verb_phrase(), word({ category: 'Verb', stem: 'walk' }), close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'walk', source_entities })[0][1]).toMatchObject({ Agent: 'follower-A/disciple-A' })
		})

		it('separates a dynamic and literal pairing with a backslash', () => {
			const source_entities = [
				main_clause(),
				noun_phrase({ 'Semantic Role': 'Most Agent-like' }), paired_word({ category: 'Noun', stem: 'follower', pairing_stem: 'disciple', pairing_type: 'dynamic-literal' }), close_phrase(),
				verb_phrase(), word({ category: 'Verb', stem: 'walk' }), close_phrase(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'walk', source_entities })[0][1]).toMatchObject({ Agent: 'follower-A\\disciple-A' })
		})

		const word_in_a_phrase = (word_entity: EncodingEntity) => [main_clause(), noun_phrase(), word_entity, close_phrase(), close_main_clause()]

		it("gives both halves the word's context, each pointing at the other", () => {
			const source_entities = word_in_a_phrase(paired_word({ category: 'Noun', stem: 'follower', pairing_stem: 'disciple' }))

			expect(contexts_of({ stem: 'follower', source_entities })).toEqual([
				[{ stem: 'follower', sense: 'A', part_of_speech: 'Noun' }, { Role: 'No Role', Pairing: 'disciple-A' }],
				[{ stem: 'disciple', sense: 'A', part_of_speech: 'Noun' }, { Role: 'No Role', Pairing: 'follower-A' }],
			])
		})

		it("marks a complex pairing's first half as unhandled and its second half as the pairing", () => {
			const source_entities = word_in_a_phrase(paired_word({ category: 'Noun', stem: 'follower', pairing_stem: 'disciple' }))
			const is_complex = ({ stem }: ConceptKey) => ['follower', 'disciple'].includes(stem)

			expect(contexts_of({ stem: 'follower', source_entities, is_complex }).map(([, context]) => context['Complex Handling'])).toEqual(['None', 'Pairing'])
		})

		it('only marks the half that is complex', () => {
			const source_entities = word_in_a_phrase(paired_word({ category: 'Noun', stem: 'follower', pairing_stem: 'disciple' }))
			const is_complex = ({ stem }: ConceptKey) => stem === 'disciple'

			expect(contexts_of({ stem: 'follower', source_entities, is_complex }).map(([, context]) => context['Complex Handling'])).toEqual([undefined, 'Pairing'])
		})
	})

	describe('complex concepts', () => {
		const is_complex = ({ stem }: ConceptKey) => stem === 'Sabbath'

		it('marks a complex word as unhandled', () => {
			const source_entities = [main_clause(), noun_phrase(), word({ category: 'Noun', stem: 'Sabbath' }), close_phrase(), close_main_clause()]

			expect(contexts_of({ stem: 'Sabbath', source_entities, is_complex })[0][1]).toEqual({ Role: 'No Role', 'Complex Handling': 'None' })
		})

		it('marks a complex word inside a complex alternate', () => {
			const source_entities = [
				main_clause(),
				sub_clause({ 'Vocabulary Alternate': 'Complex Alternate' }),
				noun_phrase(), word({ category: 'Noun', stem: 'Sabbath' }), close_phrase(),
				close_sub_clause(),
				close_main_clause(),
			]

			expect(contexts_of({ stem: 'Sabbath', source_entities, is_complex })[0][1]).toMatchObject({ 'Complex Handling': 'Complex Alternate' })
		})

		it('does not mark a word that is not complex', () => {
			const source_entities = [main_clause(), noun_phrase(), word({ category: 'Noun', stem: 'God' }), close_phrase(), close_main_clause()]

			expect(contexts_of({ stem: 'God', source_entities, is_complex })[0][1]).not.toHaveProperty('Complex Handling')
		})
	})
})
