import { LOOKUP_FILTERS } from '#lib/lookup_filters.js'
import { add_tag_to_token, set_message } from '#lib/token.js'
import { create_context_filter, create_token_filter } from '../rules_parser'
import { parse_concept_sense } from '@tabitha/domain'
import type { Token } from '#lib/types.js'
import type {
	ArgumentMatchFilter,
	PriorityOverrideRule,
	RoleFilterRuleJson,
	WordSense,
	WordStem,
	WordStemPriorityOverrides,
} from '#lib/rules/case_frame/types.js'
import type { RuleTriggerContext } from '#lib/rules/types.js'

/**
 * By default, senses with valid case frames are prioritized by letter (eg. -A is selected over -B).
 * These rules allow overriding that priority based on filters applied to the verb arguments.
 * They are ordered by priority, where the first entry in the array has the most priority.
 * Note that not all senses have a rule, only those that are different from the default letter-based priority.
 * 
 * An empty filter means that sense will always apply as long as its case frame is valid.
 * A sense can also have multiple rows in case there are multiple incompatible filters to check. (see take-B)
 * 
 * The order of the priorities mostly makes sense when referring to the theta-grids in the Ontology,
 * as overlapping and compatible argument structures need to be considered.
 */
const verb_sense_priority_overrides: WordStemPriorityOverrides[] = [
	['answer', [
		['answer-B', { 'patient': { 'stem': 'prayer' } }],
		['answer-C', { 'patient': { 'stem': 'question' } }],
	]],
	['appear', [
		['appear-B', { }],
	]],
	['argue', [
		['argue-B', { }],
	]],
	['ask', [
		['ask-B', { }],	
		['ask-D', { }],	
		['ask-F', { }],	
	]],
	['attack', [
		['attack-B', { 'agent': { 'stem': 'goat|lion|sheep' } }],
		['attack-C', { 'agent': { 'stem': 'child|person' } }],
	]],
	['be', [
		// 'be' is very particular and so each sense is specified to make the priority clear. Not all verbs will need this.
		// For example, both be-I and be-F would match 'John is with Mary'
		// but be-I is more specific and should be selected over be-F.
		// senses with unique structures
		['be-A', { }],	// patient proposition
		['be-V', { }],	// agent proposition
		['be-E', { }],	// existential
		// senses with adpositions in 'state'
		['be-I', { }],	// accompaniment (with)
		['be-G', { }],	// benefactive
		['be-P', { }],	// depiction (about)
		['be-R', { }],	// partitive (part)
		['be-T', { }],	// place of origin (from)
		['be-U', { }],	// be like
		['be-H', { 'state': { 'tag': { 'noun_category': 'temporal' } } }],
		['be-W', { 'state': { 'stem': 'family|tribe' } }],
		// senses with unique agents
		['be-J', { 'agent': { 'stem': 'date' } }],	// date
		['be-K', { 'agent': { 'stem': 'name' } }],	// name
		['be-N', { 'agent': { 'stem': 'time' } }],	// time
		['be-O', { 'agent': { 'stem': 'weather' } }],	// weather
		// senses with unique states
		['be-C', { 'state': {
			'stem': 'man|woman',
			'context': { 'precededby': [{ 'tag': { 'determiner': 'indefinite_article' }, 'skip': 'adjp_modifiers_attributive' }, { 'category': 'Adjective' }] },
		} }],	// class membership (eg. John is a wicked man)
		['be-Q', { 'state': { 'stem': 'bronze|clay|cloth|gold|iron|metal|sackcloth|silver|stone|wood' } } ],	// substance (made of)
		['be-M', { 'state': { 'tag': { 'noun_category': 'kinship' } } }],	// kinship
		['be-L', { 'state': { 'stem': 'apostle|captain|emperor|farmer|governor|judge|king|leader|officer|official|priest|prince|prophet|queen|ruler|servant|slave|teacher' } }],	// social role
		['be-S', { }],	// age
		['be-B', { }],	// equative
		['be-X', { }],	// metaphorical
		// senses with adjectives
		['be-D', { }],	// predicative
		['be-F', { }],	// general locative
	]],
	['beat', [
		['beat-A', { 'instrument': { } }],
		['beat-B', { 'patient': { 'stem': 'chest' } }],
	]],
	['become', [
		// 'become' is very particular and so each sense is specified to make the priority clear. Not all verbs will need this.
		['become-G', { }],	// become like
		['become-F', { 'agent': { 'stem': 'weather' } }],	// weather
		['become-I', { 'state': { 'tag': { 'noun_category': 'temporal' } } }],
		['become-H', { 'state': { 'stem': 'bronze|clay|cloth|gold|iron|metal|sackcloth|silver|wood' } } ],	// substance (made of)
		['become-E', { 'state': { 'stem': 'ancestor|brother|child|daughter|descendant|father|husband|mother|sister|son|wife' } }],	// kinship
		['become-C', { 'state': { 'stem': 'apostle|captain|emperor|farmer|governor|judge|king|leader|officer|official|priest|prince|prophet|queen|ruler|servant|slave|teacher' } }],	// social role
		['become-B', { }],	// class membership
		['become-D', { }],	// equative
		['become-J', { }],	// metaphorical
		['become-A', { }],	// predicative
	]],
	['believe', [
		['believe-B', { 'patient': { 'stem': 'Christ|God|Jesus' } }],
	]],
	['blame', [
		['blame-C', { 'patient_clause_different_participant': { } }],
	]],
	['break', [
		['break-C', { 'patient': { 'stem': 'law' } }],
		['break-E', { 'patient': { 'stem': 'promise|agreement' } }],
	]],
	['bring', [
		['bring-B', { 'patient': { 'tag': { 'noun_category': 'person' } } }],
		['bring-C', { 'patient': { 'tag': { 'noun_category': 'animal' } } }],
	]],
	['call', [
		['call-B', { 'state': { } }],
		['call-C', { }],
	]],
	['care', [
		['care-C', { 'patient': { 'stem': 'thing' } }],
	]],
	['carry', [
		['carry-B', { 'patient': { 'stem': 'disease|germ' } }],
	]],
	['catch', [
		['catch-C', { 'patient': { 'stem': 'fish' } }],
		['catch-D', { 'patient': { 'stem': 'disease|cold' } }],
	]],
	['change', [
		['change-B', { 'patient': { } }],
	]],
	['close', [
		['close-B', { 'patient': { 'stem': 'book|scroll' } }],
		['close-C', { 'patient': { 'stem': 'eye' } }],
		['close-D', { 'patient': { 'stem': 'mouth' } }],
	]],
	['cover', [
		['cover-C', { 'agent': { 'stem': 'cloud' } }],
	]],
	['dream', [
		['dream-A', { 'patient': { } }],	// when dream-A has a patient, prioritize it over dream-B
		['dream-B', { }],
	]],
	['escape', [
		['escape-C', { 'source': { 'stem': 'fire' } }],
	]],
	['fall', [
		['fall-B', { 'agent': { 'tag': { 'noun_category': 'person|animal' } } }],
		['fall-D', { 'agent': { 'stem': 'soldier' } }],	// Nahum 2:5 'The soldiers fell in the streets.'  When soldiers fall, it will usually be because they're dead.
	]],
	['follow', [
		['follow-D', { 'patient': { 'stem': 'road|path' } }],
	]],
	['forgive', [
		['forgive-B', { 'patient': { 'stem': 'sin' } }],
	]],
	['gather', [
		['gather-B', { 'patient': { 'stem': 'grain|wheat|wood' } }],
	]],
	['get', [
		['get-B', { 'patient': { 'tag': { 'noun_category': 'kinship' } } }],
	]],
	['give', [
		['give-C', { 'patient': { 'stem': 'authority|law|name|peace|power|promise|skill|wisdom' } }],
	]],
	['go', [
		['go-B', { 'agent': { 'stem': 'border' } }],
	]],
	['grow', [
		['grow-B', { 'up': {  } }],	// if 'up' is present, select grow-B
		['grow-D', { 'patient': { 'stem': 'food|crop' } }],
	]],
	['guard', [
		['guard-B', { 'patient': { 'stem': 'door|farm' } }],
	]],
	['have', [
		['have-H', { 'state': { 'stem': 'eunuch|man|servant|slave' } }],
		['have-G', { 'state': { 'stem': 'feast|party' } }],
		['have-F', { 'state': { 'stem': 'leaf|branch|wheel' } }],
		['have-D', { 'state': { 'stem': 'authority|custom|faith|hope|life|peace|power|problem|spirit|trouble' } }],
		['have-C', { 'state': { 'tag': { 'noun_category': 'body_part' } } }],
		['have-B', { 'state': { 'tag': { 'noun_category': 'kinship' } } }],
		['have-E', { 'state': { 'stem': 'AIDS|Avian-Influenza|cold|disease|fever|HIV|pain|sore|leprosy' } }],
		['have-I', { 'agent': { 'tag': { 'noun_category': 'locative' } } }],
		['have-A', { }],
	]],
	['hear', [
		['hear-C', { 'patient_clause_simultaneous': { } }],
	]],
	['hit', [
		['hit-A', { 'instrument': { 'stem': 'hand' } }],
		['hit-C', { 'instrument': { } }],
		['hit-B', { 'agent': { 'tag': { 'noun_category': 'animal' } } }],
	]],
	['hold', [
		['hold-A', { 'instrument': { 'stem': 'hand' } }],
		['hold-C', { 'patient': { 'stem': 'hand' } }],
	]],
	['hurt', [
		['hurt-C', { 'be_auxiliary': { } }],
	]],
	['increase', [
		['increase-B', { 'patient': { } }],
		// increase-A is wrongly flagged as allowing a patient, so this correctly prioritizes increase-B
	]],
	['know', [
		['know-C', { 'patient': { 'stem': 'law|meaning|name|secret|thing' } }],
	]],
	['laugh', [
		['laugh-B', { }],
	]],
	['leave', [
		['leave-B', { 'patient': { 'tag': { 'noun_category': 'person|animal' } } }],
	]],
	['live', [
		['live-B', { 'lifespan_oblique': { } }],
		['live-C', { 'just_like_clause': { } }],
	]],
	['lose', [
		['lose-B', { 'patient': { 'stem': 'battle|fight|war' } }],
		['lose-C', { 'patient': { 'tag': { 'noun_category': 'animal' } } }],
		['lose-C', { 'patient': { 'stem': 'coin|gold|key|money|ring|silver' } }],
	]],
	['love', [
		['love-C', { 'patient': { 'tag': { 'noun_category': 'thing|animal' } } }],
	]],
	['make', [
		['make-C', { 'patient': { 'stem': 'command|fire|god|peace|promise|wave|covenant' } }],
		['make-E', { 'patient': { 'stem': 'bread|food' } }],
	]],
	['move', [
		['move-C', { 'patient': { 'tag': { 'noun_category': 'body_part' } } }],
	]],
	['open', [
		['open-B', { 'patient': { 'stem': 'door|gate|window' } }],
		['open-C', { 'patient': { 'stem': 'book' } }],
		['open-D', { 'patient': { 'stem': 'eye' } }],
		['open-E', { 'patient': { 'stem': 'mouth' } }],
	]],
	['pay', [
		['pay-C', { 'patient': { 'stem': 'tax' } }],
	]],
	['pray', [
		['pray-D', { }],
	]],
	['prepare', [
		['prepare-B', { 'patient': { 'stem': 'feast|food|meal' } }],
		['prepare-C', { }],
	]],
	['pull', [
		['pull-B', { 'patient': { 'stem': 'net' }, 'destination': { 'stem': 'boat|ship' } }],
	]],
	['return', [
		['return-D', { 'destination': { 'stem': 'king|person' } }],
	]],
	['remember', [
		['remember-B', { 'patient': { 'stem': 'day|event|holiday' } }],
		['remember-C', { 'patient': { 'tag': { 'noun_category': 'person|animal' } } }],
		['remember-D', { 'patient': { } }],
	]],
	['rise', [
		['rise-B', { 'agent': { 'stem': 'moon|star|sun' } }],
	]],
	['run', [
		['run-B', { 'patient': { 'stem': 'army|God|king' } }],
		['run-D', { 'agent': { 'stem': 'nose' } }],
	]],
	['say', [
		['say-D', { 'agent': { 'stem': 'law' } }],
	]],
	['save', [
		['save-B', { 'patient': { 'stem': 'money' } }],
	]],
	['see', [
		['see-D', { 'patient': { 'stem': 'dream|vision' } }],
		['see-C', { }],
	]],
	['send', [
		['send-B', { 'patient': { 'stem': 'letter|message' } }],
	]],
	['shake', [
		['shake-D', { 'patient': { 'stem': 'hand' } }],
		['shake-C', { 'agent': { 'tag': { 'noun_category': 'body_part' } } }],
	]],
	['shout', [
		['shout-C', { 'agent': { 'tag': { 'noun_category': 'animal' } } }],
	]],
	['show', [
		['show-C', { 'patient': { 'stem': 'dream|vision|event|power' } }],
	]],
	['speak', [
		['speak-B', { }],
	]],
	['take', [
		['take-B', { 'patient': { 'tag': { 'noun_category': 'person' } } }],
		['take-C', { 'patient': { 'tag': { 'noun_category': 'animal' } } }],
		['take-D', { 'source': { 'tag': { 'noun_category': 'person' } } }],
		['take-E', { 'destination': { 'tag': { 'noun_category': 'person' } } }],
	]],
	['take-away', [
		['take-away-A', { 'source': { 'tag': { 'noun_category': 'person|animal' } } }],
		['take-away-B', { 'patient': { 'stem': 'honor|power' } }],
		['take-away-C', { }],	// this is the default sense of take-away
	]],
	['talk', [
		['talk-B', { }],
	]],
	['teach', [
		['teach-A', { 'patient': { } }],	// when teach-A has a patient, prioritize it over teach-B
		['teach-B', { 'patient': { 'stem': 'lesson|message|thing|law' } }],
		['teach-C', { }],
	]],
	['tell', [
		// prioritize tell-C over tell-A due to the presence of the 'about'. tell-A may count as valid if there is a relative clause on its patient.
		['tell-C', { }],
	]],
	['throw', [
		['throw-C', { }],
		['throw-D', { 'destination': { 'stem': 'ground|floor' } }],
		['throw-E', { 'destination': { 'stem': 'air' } }],
	]],
	['understand', [
		['understand-C', { }],
	]],
	['unite', [
		['unite-B', { }],
	]],
	['wait', [
		['wait-C', { 'patient': { } }],
	]],
	['want', [
		['want-D', { 'patient': { 'stem': 'peace|health|life' } }],
	]],
	['wash', [
		['wash-A', { 'patient': { 'tag': { 'noun_category': 'person|body_part' } } }],
		['wash-C', { 'patient': { 'stem': 'clothes|coat|robe' } }],
	]],
	['weigh', [
		['weigh-A', { 'patient': { 'stem': 'gram|kilogram|amount' } }],
		['weigh-B', { }],
	]],
	['worry', [
		['worry-B', { }],
	]],
	['write', [
		['write-F', { 'patient': { 'stem': 'law|command|commandment' } }],
		['write-G', { 'patient': { 'stem': 'name' } }],
	]],
]

/**
 * By default, senses with valid case frames are prioritized by letter (eg. -A is selected over -B).
 * These rules allow overriding that priority based on filters applied to the adjective arguments.
 * They are ordered by priority, where the first entry in the array has the most priority.
 * Note that not all senses have a rule, only those that are different from the default letter-based priority.
 * 
 * An empty filter means that sense will always apply as long as its case frame is valid.
 * 
 * Many adjective sense B's have a nominal argument where sense A does not, so if sense B has a
 * valid argument, it needs to be entered here in order to prioritize it over sense A.
 */
const adjective_sense_priority_overrides: WordStemPriorityOverrides[] = [
	['afraid', [['afraid-B', { }]]],
	['amazed', [['amazed-B', { }]]],
	['angry', [['angry-B', { }]]],
	['ashamed', [['ashamed-B', { }]]],
	['close', [['close-B', { }]]],
	['cruel', [['cruel-B', { }]]],
	['faithful', [
		['faithful-B', { }],
		// When faithful-C has a nominal argument, it should be prioritized over -A
		['faithful-C', { 'nominal_argument': { } }],
	]],
	['full', [['full-B', { }]]],
	['gentle', [['gentle-B', { }]]],
	['kind', [['kind-B', { }]]],
	['long', [
		['long-C', { }],
		['long-B', { 'nominal_argument': { 'stem': 'time' } }],
	]],
	['loyal', [
		// Only when loyal-B has a nominal argument should it be prioritized over loyal-A
		['loyal-B', { 'nominal_argument': { } }],
	]],
	['merciful', [['merciful-B', { }]]],
	['old', [['old-B', { }]]],
	['patient', [['patient-B', { }]]],
	['proud', [['proud-B', { }]]],
	['ready', [['ready-C', { }]]],
	['sad', [
		// Only when sad-B has a nominal argument should it be prioritized over sad-A
		['sad-B', { 'nominal_argument': { } }],
	]],
	['surprised', [['surprised-C', { }]]],
	['upset', [
		['upset-B', { }],
		['upset-C', { }],
	]],
	['wide', [['wide-B', { }]]],
]

/**
 * By default, senses with valid case frames are prioritized by letter (eg. -A is selected over -B).
 * These rules allow overriding that priority based on filters applied to the adposition usage.
 * They are ordered by priority, where the first entry in the array has the most priority.
 * Note that not all senses have a rule, only those that are different from the default letter-based priority.
 * 
 * An empty filter means that sense will always apply as long as its case frame is valid.
 */
const adposition_sense_priority_overrides: WordStemPriorityOverrides[] = [
	['at', [
		['at-B', { 'in_noun_phrase': { 'tag': { 'noun_category': 'temporal' } } }],
	]],
	['if', [
		['if-B', { 'were': { } }],
		['if-C', { 'had': { } }],
	]],
	['in', [
		['in-B', { 'in_noun_phrase': { 'stem': 'city|country|land|nation|region|town|village|desert|field|garden|kingdom|Israel|Egypt|Babylon|Assyria|Persia|Judah' } }],
		['in-D', { 'in_noun_phrase': { 'stem': 'army|tribe|family|group' } }],
		['in-E', { 'in_noun_phrase': { 'tag': { 'noun_category': 'temporal' } } }],
		['in-F', { 'in_noun_phrase': { 'stem': 'ground|water|sand|dust|dirt' } }],
		['in-G', { 'in_noun_phrase': { 'stem': 'book|scroll|letter|law' } }],
		['in-I', { 'in_noun_phrase': { 'stem': 'dream|vision' } }],
		['in-K', { 'in_noun_phrase': { 'stem': 'Greek|Hebrew|Aramaic' } }],
	]],
	['on', [
		['on-B', { 'in_noun_phrase': { 'stem': 'earth|ground' } }],
		['on-E', { 'in_noun_phrase': { 'tag': { 'noun_category': 'temporal' } } }],
	]],
	['so', [
		['so-C', { 'would': { } }],
		['so-A', { 'could': { } }],
		['so-B', { }],
	]],
]

function parse_sense_rule([sense, sense_rule_json]: PriorityOverrideRule): [WordSense, ArgumentMatchFilter] {
	const role_filters = Object.entries(sense_rule_json).map(parse_role_rule)
	return [sense, role_match => role_filters.every(filter => filter(role_match))]

	function parse_role_rule([role_tag, role_filter_json]: [string, RoleFilterRuleJson]): ArgumentMatchFilter {
		const trigger = create_token_filter(role_filter_json)
		const context = create_context_filter(role_filter_json.context)

		return role_matches => {
			const match_result = role_matches.find(match => match.role_tag === role_tag)
			if (!match_result) {
				return false
			}

			return match_result.trigger_contexts.some(({ tokens, trigger_index, trigger_token }) =>
				trigger(trigger_token) && context(tokens, trigger_index).success)
		}
	}
}

const VERB_SENSE_FILTER_RULES = new Map<WordStem, [WordSense, ArgumentMatchFilter][]>(verb_sense_priority_overrides.map(parse_sense_override))
const ADJECTIVE_SENSE_FILTER_RULES = new Map<WordStem, [WordSense, ArgumentMatchFilter][]>(adjective_sense_priority_overrides.map(parse_sense_override))
const ADPOSITION_SENSE_FILTER_RULES = new Map<WordStem, [WordSense, ArgumentMatchFilter][]>(adposition_sense_priority_overrides.map(parse_sense_override))

const SENSE_FILTER_RULES = new Map<string, Map<WordStem, [WordSense, ArgumentMatchFilter][]>>([
	['Verb', VERB_SENSE_FILTER_RULES],
	['Adjective', ADJECTIVE_SENSE_FILTER_RULES],
	['Adposition', ADPOSITION_SENSE_FILTER_RULES],
])

function parse_sense_override([stem, sense_rules]: WordStemPriorityOverrides): [WordStem, [WordSense, ArgumentMatchFilter][]] {
	return [stem, sense_rules.map(parse_sense_rule)]
}

export function select_sense(trigger_context: RuleTriggerContext) {
	const token = trigger_context.trigger_token
	select_word_sense({ token, trigger_context })

	if (!token.lookup_results[0]?.case_frame) {
		return
	}
	// apply the selected result's argument actions
	// apply to all present arguments, even 'extra' ones, since the usage info may be inaccurate
	const selected_result = token.lookup_results[0].case_frame.result
	const present_arguments = [...selected_result.valid_arguments, ...selected_result.extra_arguments]
	for (const argument of present_arguments) {
		for (const argument_context of argument.trigger_contexts) {
			argument.rule.trigger_rule.action(argument_context)
			argument_context.trigger_token.applied_rules.push(`transform:argument - ${argument_context.rule_id}`)
		}
		if (argument.rule.main_word_tag) {
			add_tag_to_token({ token, tag: argument.rule.main_word_tag, rule_id: argument.rule.trigger_rule.id })
		}
	}
}

export function select_pairing_sense(trigger_context: RuleTriggerContext) {
	if (!trigger_context.trigger_token.pairing) {
		return
	}
	select_word_sense({ token: trigger_context.trigger_token.pairing, trigger_context })
}

function find_matching_sense(token: Token): string | undefined {
	if (token.lookup_results.every(result => result.case_frame.result.status === 'unchecked')) {
		return undefined
	}
	
	const stem = token.lookup_results[0].stem
	const category = token.lookup_results[0].part_of_speech
	const sense_filters = SENSE_FILTER_RULES.get(category)?.get(stem) ?? []
	const matching_sense = sense_filters.find(sense_matches)?.[0]
	return matching_sense ? parse_concept_sense(matching_sense)!.sense : undefined

	function sense_matches([sense, match_filter]: [WordSense, ArgumentMatchFilter]): boolean {
		const stem_and_sense = parse_concept_sense(sense)
		if (!stem_and_sense) return false

		const lookup = token.lookup_results.find(LOOKUP_FILTERS.MATCHES_SENSE(stem_and_sense))
		if (!lookup) return false

		const case_frame = lookup.case_frame

		return case_frame.result.status === 'valid' && match_filter(case_frame.result.valid_arguments)
	}
}

function select_word_sense({ token, trigger_context }: { token: Token; trigger_context: RuleTriggerContext }) {
	if (!token.lookup_results.some(LOOKUP_FILTERS.IS_IN_ONTOLOGY)) {
		return
	}

	const stem = token.lookup_results[0].stem

	// Move the valid lookups to the top
	const valid_lookups = token.lookup_results.filter(({ case_frame }) => ['valid', 'unchecked'].includes(case_frame.result.status))
	const invalid_lookups = token.lookup_results.filter(({ case_frame }) => case_frame.result.status === 'invalid')
	token.lookup_results = [...valid_lookups, ...invalid_lookups]
	
	// Use the matching valid sense, or else the first valid sense, or else sense A.
	// The lookups should already be ordered alphabetically so the first valid sense is the lowest letter
	const default_matching_sense = find_matching_sense(token) ?? valid_lookups.at(0)?.sense ?? 'A'

	if (token.specified_sense && token.specified_sense === default_matching_sense) {
		set_message({ trigger_context, message_info: { token_to_flag: token, suggest: 'Consider removing the sense, as it would be selected by default.', plain: true } })
	}

	const sense_to_select = token.specified_sense || default_matching_sense
	
	// put the selected sense at the top of the results
	const selected_index = token.lookup_results.findIndex(LOOKUP_FILTERS.MATCHES_SENSE({ stem, sense: sense_to_select }))
	if (selected_index >= 0) {
		const selected_result = token.lookup_results.splice(selected_index, 1)[0]
		token.lookup_results = [selected_result, ...token.lookup_results]
	}

}
