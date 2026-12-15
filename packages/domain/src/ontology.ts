import type { ConceptKey, PartOfSpeech, SourceConceptData } from '@tabitha/types'

/**
 * Matches linguistic concept-sense identifiers formatted as `<stem>-<SENSE_LETTER>`.
 *
 * @example
 * Positive: "love-A", "grace-B", "holy_spirit-A"
 * Negative: "love", "love-1", "love-a"
 */
const CONCEPT_SENSE_REGEX = /^(.*)-([A-Z])$/

const SENSE_LETTER_REGEX = /^[A-Z]$/

/** The level given to a term that isn't in the Ontology */
export const LEVEL_NOT_IN_ONTOLOGY = -1

/** The level given to a function word, which the Ontology lists but doesn't level */
export const LEVEL_FUNCTION_WORD = -2

/** What each of the Ontology's levels means */
export const LEVEL_LABELS = new Map<number, string>([
	[0, 'Semantic Primitive'],
	[1, 'Semantic Molecule'],
	[2, 'Complex - usually explicated'],
	[3, 'Complex - usually in a complex alternate'],
	[4, 'Inexplicable'],
])

const SIMPLE_LEVELS = new Set([0, 1])
const COMPLEX_LEVELS = new Set([2, 3])

export const is_simple_level = (level: number): boolean => SIMPLE_LEVELS.has(level)

export const is_complex_level = (level: number): boolean => COMPLEX_LEVELS.has(level)

/**
 * Matches UI search wildcard characters (`*` and `#`).
 *
 * @example
 * Positive: "lov*", "gr#ce", "*peace*"
 * Negative: "love", "grace"
 */
const SQL_WILDCARD_CHAR_REGEX = /[*#]/g

/**
 * Matches linguistic gloss classifier prefixes used in source data dictionaries.
 *
 * @example
 * Positive: "(universal primitive) ", "(LDV) ", "(complex) ", "(complex alternate) ", "(inexplicable) "
 * Negative: "(noun)", "(verb)"
 */
const GLOSS_CLASSIFIER_REGEX = /\((universal primitive|LDV|complex|complex alternate|inexplicable)\) /g

/**
 * Normalizes user search wildcards (`*` and `#`) into SQL `LIKE` wildcard `%`.
 *
 * @param wildcard_str Search query string containing possible `*` or `#`
 * @returns Normalized SQL search pattern
 *
 * @example
 * normalize_wildcards("lov*") -> "lov%"
 * normalize_wildcards("gr#ce") -> "gr%ce"
 */
export function normalize_wildcards(wildcard_str: string): string {
	return wildcard_str.replace(SQL_WILDCARD_CHAR_REGEX, '%')
}

/**
 * Parses a concept-sense key into its constituent stem and uppercase sense letter.
 *
 * @param key Potential concept sense identifier (e.g. "love-A")
 * @returns Parsed object with stem and sense, or null if key does not match
 *
 * @example
 * parse_concept_sense("love-A") -> { stem: "love", sense: "A" }
 * parse_concept_sense("invalid") -> null
 */
export function parse_concept_sense(key: string): { stem: string; sense: string } | null {
	const match = key.trim().match(CONCEPT_SENSE_REGEX)
	if (!match) return null
	return {
		stem: match[1],
		sense: match[2],
	}
}

/**
 * Parses a composite concept key formatted as `<stem>-<SENSE_LETTER>-<part_of_speech>` into its
 * constituent stem, sense, and part of speech. Reads from the right, since a part of speech never has
 * a hyphen but a stem can, so hyphenated stems like "father-in-law" survive. Splitting rather than
 * matching `/^(.+?)-([A-Z])-(.+)$/` keeps it linear on keys from URL params, where that regex
 * backtracks quadratically.
 *
 * @param key Potential composite concept identifier (e.g. "love-A-Verb")
 * @returns Parsed ConceptKey object, or null if key does not match
 *
 * @example
 * parse_concept_key("love-A-Verb") -> { stem: "love", sense: "A", part_of_speech: "Verb" }
 * parse_concept_key("invalid") -> null
 */
export function parse_concept_key(key: string): ConceptKey | null {
	const parts = key.trim().split('-')
	const part_of_speech = parts.pop() ?? ''
	const sense = parts.pop() ?? ''
	const stem = parts.join('-')
	if (!stem || !part_of_speech || !SENSE_LETTER_REGEX.test(sense)) return null

	return { stem, sense, part_of_speech: part_of_speech as PartOfSpeech }
}

/**
 * Writes a concept's stem and sense the way `parse_concept_sense` reads them.
 *
 * @example
 * format_concept_sense({ stem: "love", sense: "A" }) -> "love-A"
 */
export function format_concept_sense({ stem, sense }: { stem: string; sense: string }): string {
	return `${stem}-${sense}`
}

export function format_pairing({ entity, dynamic_separator = '\\' }: { entity: SourceConceptData, dynamic_separator?: '\\' | '|' }) {
	const { concept, pairing_concept, pairing_type } = entity
	if (!concept || !pairing_concept) return ''

	const separator = pairing_type === 'dynamic-literal' ? dynamic_separator : '/'
	return `${format_concept_sense(concept)}${separator}${format_concept_sense(pairing_concept)}`
}

/**
 * Writes a concept's stem, sense and part of speech the way `parse_concept_key` reads them.
 *
 * @example
 * format_concept_key({ stem: "love", sense: "A", part_of_speech: "Verb" }) -> "love-A-Verb"
 */
export function format_concept_key({ stem, sense, part_of_speech }: { stem: string; sense: string; part_of_speech: string }): string {
	return `${format_concept_sense({ stem, sense })}-${part_of_speech}`
}

type ConceptCompare = Omit<ConceptKey, 'part_of_speech'> & {
	part_of_speech: string
}

export function concepts_match({ a, b }: { a: ConceptCompare, b: ConceptCompare }) {
	return a.stem === b.stem && a.sense === b.sense && a.part_of_speech === b.part_of_speech
}

/**
 * Strips dictionary classifier prefixes from a gloss definition.
 *
 * @param gloss Raw gloss text with potential classifier prefix
 * @returns Clean gloss text
 *
 * @example
 * strip_gloss_classifiers("(universal primitive) to know") -> "to know"
 * strip_gloss_classifiers("(complex) father-in-law") -> "father-in-law"
 */
export function strip_gloss_classifiers(gloss: string): string {
	return gloss.replace(GLOSS_CLASSIFIER_REGEX, '')
}
