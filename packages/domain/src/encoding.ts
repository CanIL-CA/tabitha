import type { SourceEntityCategory } from '@tabitha/types'

/**
 * TBTA's syntactic categories by the number its databases store in `SyntacticCategory` columns
 * (`Features_Source`, `SyntacticCategories`): the word categories from 1, then the phrase and clause categories from 101.
 */
export const SYNTACTIC_CATEGORIES_BY_INDEX: Record<number, SourceEntityCategory> = {
	1: 'Noun',
	2: 'Verb',
	3: 'Adjective',
	4: 'Adverb',
	5: 'Adposition',
	6: 'Conjunction',
	7: 'Phrasal',
	8: 'Particle',
	101: 'Noun Phrase',
	102: 'Verb Phrase',
	103: 'Adjective Phrase',
	104: 'Adverb Phrase',
	105: 'Clause',
}
