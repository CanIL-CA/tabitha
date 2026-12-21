import { API_KEY_AQUIFER } from '$app/env/private'
import { BRIEF_HEADINGS_ENGLISH } from '#lib/lookups.js'
import { USFM_BOOK_CODES } from '@tabitha/domain/usfm'
import { AiResponseError, check_input_safety, type AiCallDefaults, type AiClient } from '@tabitha/ai'
import translate_prompt from './translate_prompt.md?raw'
import brief_main_prompt from './brief_main_prompt.md?raw'
import { json_response_schema } from './json_response_schema'
import type { VerseReference, CopilotBriefResult, CopilotErrorResult, CopilotBriefHeadingsResult } from '@tabitha/types'
import type { BriefInput, BriefTnnBasedOutput, CopilotStep } from '#lib/types.js'
import { CopilotError, to_error_result } from '../copilot_core'

// The AI Gateway's prompt-injection guardrail is off gateway-wide (see @tabitha/ai's input_guard
// and ADR 0007), so this is a local, best-effort substitute scoped to the third-party content
// fetched here: SIL's Open Translators Notes from the Aquifer API. Unlike a TaBiThA-user-authored
// verse, this is untrusted external text (a compromised/malicious API response, not a malicious
// teammate), so the cap is generous -- a full notes document, not a single verse. It is measured
// on Aquifer's raw editor-document JSON, markup included, and a book's verse 1 carries that book's
// whole introduction: the longest seen (2 Corinthians 1:1) is ~29,000 characters.
const MAX_TNN_TEXT_LENGTH = 50000

// Longer than the AI Gateway's 1-hour default (tools/gateway/config.ts) -- workshop settings
// often re-check or regenerate the same verse's brief well past an hour, and these calls are
// fully deterministic (fixed model/temperature/seed, JSON-schema output, no per-request-unique
// data), so a stale cache entry is never a correctness concern, only a cost one.
const ONE_WEEK_IN_SECONDS = 7 * 24 * 60 * 60

// Vertex's default level (MEDIUM) spent about 73% of the brief's billed output on thinking. In the
// blind review of 30 verses (eval variant `brief-thinking-low`) reviewers found LOW no worse, with
// 58% fewer billed output tokens and 35% less model time.
const BRIEF_THINKING = { thinkingLevel: 'LOW' } as AiCallDefaults['thinkingConfig']

// Aquifer answers a missing api-key header (and a rate-limited request) with 406, not 401.
const AQUIFER_STATUS_MESSAGES: Record<number, string> = {
	401: 'Authorization error fetching the TNN notes from Aquifer.',
	403: 'Authorization error fetching the TNN notes from Aquifer.',
	406: 'Aquifer rejected the request for TNN notes (missing API key or rate limit exceeded).',
	429: 'Aquifer rate limit exceeded while fetching the TNN notes. Please try again shortly.',
}

// A bad key (401, 403, 406) fails every attempt. A 429 needs longer than a retry's wait but
// does clear, and 5xx responses are transient, so those stay retryable.
const AQUIFER_UNRETRYABLE_STATUSES = new Set([401, 403, 406])

async function fetch_aquifer(path: string): Promise<Response> {
	const url = `https://api.aquifer.bible${path}`
	const response = await fetch(url, { headers: { 'api-key': API_KEY_AQUIFER } })
		.catch((error: unknown) => {
			throw new CopilotError({ message: 'Could not reach Aquifer to fetch the TNN notes.', cause: error })
		})
	if (response.ok) return response

	console.error(`HTTP error: received response of status ${response.status} (${response.statusText}) from ${url}`)
	throw new CopilotError({ message: AQUIFER_STATUS_MESSAGES[response.status] ?? `Error fetching the TNN notes from Aquifer (HTTP ${response.status}).`, retryable: !AQUIFER_UNRETRYABLE_STATUSES.has(response.status) })
}

async function get_aquifer_content_ids(verse: VerseReference): Promise<number[]> {
	const queryParams = new URLSearchParams({
		languageCode: 'eng',
		resourceCollectionCode: 'SILOpenTranslatorsNotes',
		bookCode: USFM_BOOK_CODES[verse.book],
		startChapter: verse.chapter.toString(),
		endChapter: verse.chapter.toString(),
		startVerse: verse.verse.toString(),
		endVerse: verse.verse.toString(),
	})
	const response = await fetch_aquifer(`/resources/search?${queryParams.toString()}`)
	const result = await response.json() as { items: { id: number }[] }
	return result.items.map(({ id }) => id)
}

type BriefOptions = {
	input: BriefInput
	ai: AiClient
	on_step?: (step: CopilotStep) => void
}

// Resolves to null when Aquifer simply has no translator notes for the verse (whole books, e.g.
// Acts, are uncovered) -- a normal outcome, unlike the failures that throw.
async function get_tnn_based_info({ input, ai, on_step }: BriefOptions): Promise<BriefTnnBasedOutput | null> {
	on_step?.('aquifer')
	const [contentId] = await get_aquifer_content_ids(input.verse)
	if (contentId === undefined) return null

	const aquifer_response = await fetch_aquifer(`/resources/${contentId}`)
	const tnn_text = await aquifer_response.text()
	const safety_issue = check_input_safety({
		text: tnn_text,
		max_length: MAX_TNN_TEXT_LENGTH,
		too_long_message: 'The Aquifer translator notes for this verse are too long to process.',
		suspicious_message: 'Potential safety issue found in the TNN notes.',
		log_label: 'copilot: brief (tnn)',
	})
	if (safety_issue) {
		console.warn(`copilot: brief rejected Aquifer TNN content for content ID ${contentId} (${tnn_text.length} characters): ${safety_issue}`)
		throw new CopilotError({ message: safety_issue, retryable: false })
	}

	const prompt = {
		verseReference: `${input.verse.book} ${input.verse.chapter}:${input.verse.verse}`,
		rigorMode: input.settings.rigor,
		tnnText: tnn_text,
		lwcVerse: input.notes_result.lwc_text ?? input.notes_result.english_text,
		tabithaNotes: input.notes_result.notes,
	}

	on_step?.('brief')
	try {
		return await ai.generate_json<BriefTnnBasedOutput>({
			contents: prompt,
			system_instruction: brief_main_prompt,
			schema: json_response_schema,
			config: {
				thinkingConfig: BRIEF_THINKING,
				httpOptions: { headers: { 'cf-aig-cache-ttl': String(ONE_WEEK_IN_SECONDS) } },
			},
		})
	} catch (error) {
		const message = error instanceof Error ? error.message : `${error}`
		throw new CopilotError({ message: `Error incorporating TNN-based notes: ${message}` })
	}
}

const translation_opener = '[['
const translation_delimiter = '||'
const translation_closer = ']]'
const placeholder_opener = '{{'
const placeholder_closer = '}}'

export function mark_for_translation({ text, target_language, source_language = 'English' }: { text: string, target_language: string, source_language?: string }): string {
	return source_language !== target_language ? `${translation_opener}${text}${translation_delimiter}${source_language}${translation_delimiter}${target_language}${translation_closer}` : text
}

type TranslationRequest = {
	id: number
	text: string
	sourceLanguage: string
	targetLanguage: string
}

type Translation = {
	id: number
	translation: string
}

const translation_schema = {
	type: 'array',
	items: {
		type: 'object',
		properties: {
			id: { type: 'integer' },
			translation: { type: 'string' },
		},
		required: ['id', 'translation'],
	},
}

export async function translate_json<T>({ obj, ai }: { obj: T, ai: AiClient }): Promise<T> {
	const requests: TranslationRequest[] = []
	const ids_by_text = new Map<string, number>()

	// TODO use Regex?
	let text = JSON.stringify(obj)
	while (true) {
		const opener_index = text.indexOf(translation_opener)
		if (opener_index === -1)
			break
		const closer_index = text.indexOf(translation_closer, opener_index + translation_opener.length)
		const [translation_text, source_language, target_language] = text.substring(opener_index + translation_opener.length, closer_index).split(translation_delimiter)

		let id = ids_by_text.get(translation_text)
		if (id === undefined) {
			id = requests.length
			ids_by_text.set(translation_text, id)
			requests.push({ id, text: translation_text, sourceLanguage: source_language, targetLanguage: target_language })
		}
		text = `${text.slice(0, opener_index)}${placeholder_opener}${id}${placeholder_closer}${text.slice(closer_index + translation_closer.length)}`
	}

	if (!requests.length) {
		return obj
	}

	const translations = await translate_requests({ requests, ai })
	const missing = requests.filter(request => !translations.has(request.id))
	if (missing.length) {
		const retried = await translate_requests({ requests: missing, ai })
		retried.forEach((translation, id) => translations.set(id, translation))
	}

	const untranslated = requests.length - translations.size
	if (untranslated) {
		console.warn(`copilot: translate_json kept the source text for ${untranslated} of ${requests.length} strings the model did not translate`)
	}

	// The request text was cut from JSON, so it is still JSON-escaped; a translation is not yet.
	const filled = text.replace(/\{\{(\d+)\}\}/g, (placeholder, id) => {
		const request = requests[Number(id)]
		if (!request) return placeholder
		const translation = translations.get(request.id)
		return translation === undefined ? request.text : JSON.stringify(translation).slice(1, -1)
	})
	return JSON.parse(filled)
}

// Matched by id, not position, so a dropped or reordered item can't shift the rest onto the
// wrong notes. Anything missing is simply absent from the map.
async function translate_requests({ requests, ai }: { requests: TranslationRequest[], ai: AiClient }): Promise<Map<number, string>> {
	const ids_sent = new Set(requests.map(request => request.id))
	const translations = new Map<number, string>()
	for (const { id, translation } of await request_translations({ requests, ai })) {
		if (ids_sent.has(id) && typeof translation === 'string') translations.set(id, translation)
	}
	return translations
}

async function request_translations({ requests, ai }: { requests: TranslationRequest[], ai: AiClient }): Promise<Translation[]> {
	const contents = requests.map(request => ({ ...request, text: JSON.parse(`"${request.text}"`) as string }))
	try {
		const result = await ai.generate_json<Translation[]>({
			contents,
			system_instruction: translate_prompt,
			schema: translation_schema,
			config: {
				httpOptions: { headers: { 'cf-aig-cache-ttl': String(ONE_WEEK_IN_SECONDS) } },
			},
		})
		return Array.isArray(result) ? result : []
	} catch (error) {
		if (!(error instanceof AiResponseError)) throw error
		return []
	}
}

export async function create_brief_for_verse({ input, ai, on_step }: BriefOptions): Promise<CopilotBriefResult | CopilotErrorResult> {
	function to_translate(text: string): string {
		return mark_for_translation({ text, target_language: input.settings.lwc })
	}

	try {
		const brief_without_tnn: CopilotBriefResult = {
			type: 'brief',
			verse: input.verse,
			english_text: input.notes_result.english_text,
			lwc_text: input.notes_result.lwc_text ?? input.notes_result.english_text,
			semantic_notes: input.notes_result.notes,
			tnn_available: false,
			tnn_notes: [],
			cultural_background: [],
			image_keywords: [],
			consultant_decisions: [],
		}

		const tnn_based_info = await get_tnn_based_info({ input, ai, on_step })
		if (!tnn_based_info) return brief_without_tnn

		return {
			...brief_without_tnn,
			tnn_available: true,
			tnn_notes: tnn_based_info.section4.notes.map(note => to_translate(note.text)),
			cultural_background: tnn_based_info.section5.cultural.concat(tnn_based_info.section5.background).map(note => ({
				term: to_translate(note.term),
				summary: to_translate(note.summary),
			})),
			consultant_decisions: tnn_based_info.section7.decisions.map(decision => ({
				status: to_translate(decision.status),
				text: to_translate(decision.text),
			})),
		}
	} catch (error) {
		const ref_display = `${input.verse.book} ${input.verse.chapter}:${input.verse.verse}`
		console.error(`Error for ${ref_display}: ${error instanceof Error ? error.message : error}`)
		return to_error_result({ verse: input.verse, error, fallback_message: 'Unexpected error generating brief.' })
	}
}

export async function get_brief_headings({ lwc, ai }: { lwc: string, ai: AiClient }): Promise<CopilotBriefHeadingsResult> {
	if (lwc === 'English') {
		return BRIEF_HEADINGS_ENGLISH
	}

	const headings_for_translation: CopilotBriefHeadingsResult = {
		'semantic_notes': mark_for_translation({ text: BRIEF_HEADINGS_ENGLISH.semantic_notes, target_language: lwc }),
		'tnn_notes': mark_for_translation({ text: BRIEF_HEADINGS_ENGLISH.tnn_notes, target_language: lwc }),
		'cultural_background': mark_for_translation({ text: BRIEF_HEADINGS_ENGLISH.cultural_background, target_language: lwc }),
		'image_keywords': mark_for_translation({ text: BRIEF_HEADINGS_ENGLISH.image_keywords, target_language: lwc }),
		'consultant_decisions': mark_for_translation({ text: BRIEF_HEADINGS_ENGLISH.consultant_decisions, target_language: lwc }),
	}

	try {
		return await translate_json({ obj: headings_for_translation, ai })
	} catch (error) {
		console.warn(`Error translating brief headings into ${lwc}. Defaulting to English. '${error}'`)
		return BRIEF_HEADINGS_ENGLISH
	}
}