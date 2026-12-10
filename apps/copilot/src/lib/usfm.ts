import { split_decision_lines } from './decision_text'
import { BRIEF_HEADINGS_ENGLISH, lwc_info } from './lookups'
import type { CopilotBriefHeadingsResult, CopilotBriefResult, CopilotBriefSection, CopilotDiscernResult, CopilotNote, CopilotResult, VerseReference } from '@tabitha/types'
import type { CopilotMode } from '#lib/types.js'

type UsfmDocumentOptions = {
	book: string
	book_code: string
	mode: CopilotMode
	results: CopilotResult[]
	lwc: string
	headings?: CopilotBriefHeadingsResult
}

export function convert_to_usfm_document({ book, book_code, mode, results, lwc, headings }: UsfmDocumentOptions): string {
	const verse_lines = results.flatMap((result, i) => {
		const is_new_chapter = result.verse.chapter !== results[i - 1]?.verse.chapter
		const separator = is_new_chapter ? `\\c ${result.verse.chapter}` : '\\b'
		return [separator, convert_to_usfm({ result, lwc, headings })]
	})
	const range = format_range({ book, verses: results.map(result => result.verse) })
	return [
		`\\id ${book_code} TaBiThA ${mode} notes - ${lwc} - ${range}`,
		'\\ide UTF-8',
		`\\h ${book}`,
		`\\toc1 TaBiThA Notes on ${book}`,
		`\\toc2 ${book}`,
		`\\toc3 ${book_code.toLowerCase().replace(/[a-z]/, letter => letter.toUpperCase())}`,
		'\\mt2 TaBiThA Translation Notes',
		`\\mt1 ${book}`,
		...verse_lines,
	].join('\n')
}

function format_range({ book, verses }: { book: string, verses: VerseReference[] }): string {
	const first = verses.at(0)
	const last = verses.at(-1)
	if (!first || !last) return book
	if (first.chapter !== last.chapter) return `${book} ${first.chapter}:${first.verse}-${last.chapter}:${last.verse}`
	if (first.verse !== last.verse) return `${book} ${first.chapter}:${first.verse}-${last.verse}`
	return `${book} ${first.chapter}:${first.verse}`
}

export function convert_to_usfm({ result, lwc, headings }: { result: CopilotResult, lwc: string, headings?: CopilotBriefHeadingsResult }): string {
	if (result.type === 'error') {
		return `\\p \\v ${result.verse.verse} Unexpected issue getting notes for this verse: ${result.error}`
	} else if (result.type === 'discern') {
		return convert_to_usfm_for_discern({ result, lwc, headings: headings ?? BRIEF_HEADINGS_ENGLISH })
	} else {
		return convert_to_usfm_for_brief({ result, lwc, headings: headings ?? BRIEF_HEADINGS_ENGLISH })
	}
}

function convert_to_usfm_for_brief({ result, lwc, headings }: { result: CopilotBriefResult, lwc: string, headings: CopilotBriefHeadingsResult }): string {
	function create_section<T extends CopilotBriefSection>({ section, transformer }: { section: T, transformer: (item: CopilotBriefResult[T][number]) => string }): string[] {
		const items = result[section]
		if (!items.length) return []
		return [`\\s3 ${headings[section]}`, ...items.map(item => `\\li1 ${transformer(item)}`)]
	}

	const { title, body } = split_title({ text: result.lwc_text, lwc })
	return [
		...title ? [`\\s1 ${title}`] : [],
		`\\p \\v ${result.verse.verse} ${mark_implicit_text(body)}`,
		...create_section({ section: 'semantic_notes', transformer: format_semantic_note }),
		...create_section({ section: 'tnn_notes', transformer: format_tnn_note }),
		...create_section({ section: 'cultural_background', transformer: ({ term, summary }) => `\\bd ${term}\\bd* — ${summary}` }),
		...create_section({ section: 'image_keywords', transformer: keyword => keyword }),
		...create_section({
			section: 'consultant_decisions',
			transformer: ({ status, text }) => `\\bd ${status}\\bd* — ${split_decision_lines(text).join(' ')}`,
		}),
	].join('\n')
}

function convert_to_usfm_for_discern({ result, lwc, headings }: { result: CopilotDiscernResult, lwc: string, headings: CopilotBriefHeadingsResult }): string {
	const english = split_title({ text: result.english_text, lwc: 'English' })
	const lwc_verse = result.lwc_text ? split_title({ text: result.lwc_text, lwc }) : undefined
	const titles = [english.title, lwc_verse?.title].filter(title => title !== undefined)
	return [
		...titles.map(title => `\\s1 ${title}`),
		`\\p \\v ${result.verse.verse} ${mark_implicit_text(english.body)}`,
		...lwc_verse ? [`\\p ${mark_implicit_text(lwc_verse.body)}`] : [],
		...result.notes.length ? [`\\s3 ${headings.semantic_notes}`] : [],
		...result.notes.map(note => `\\li1 ${format_semantic_note(note)}`),
	].join('\n')
}

// A verse that starts a new section opens with "<title tag> <section heading>.", e.g. "Title: God continues warning the priests."
function split_title({ text, lwc }: { text: string, lwc: string }): { title?: string, body: string } {
	const title_tag = lwc_info[lwc]?.title_tag ?? lwc_info['English'].title_tag!
	if (!text.startsWith(title_tag)) return { body: text }

	const [title_match, title] = text.slice(title_tag.length).match(/^\s*(.+?)\.(?:\s+|$)/) ?? []
	if (!title_match) return { body: text }
	return { title, body: text.slice(title_tag.length + title_match.length) }
}

const IMPLICIT_TEXT = /<<.*?>>/g

function mark_implicit_text(text: string): string {
	return text.replace(IMPLICIT_TEXT, '\\add $&\\add*')
}

function format_semantic_note({ trigger, quoted_text, meaning, check }: CopilotNote): string {
	const quoted_span = quoted_text ? ` \\bd “${quoted_text.replace(IMPLICIT_TEXT, '\\+add $&\\+add*')}”\\bd* —` : ''
	return `\\it ${trigger.name}:\\it*${quoted_span} ${meaning} ${check}`
}

const NOTE_HEADWORD = /^([^:—\n]+?)\s*(?:--|—|:)\s+(.+)$/s
const MAX_HEADWORD_WORDS = 6

// A translator note often opens with the word or phrase it is about, as in "And now: The Hebrew word...".
function format_tnn_note(note: string): string {
	const [, headword, explanation] = note.match(NOTE_HEADWORD) ?? []
	const is_short_headword = headword !== undefined && headword.split(/\s+/).length <= MAX_HEADWORD_WORDS
	return is_short_headword ? `\\bd ${headword}\\bd* — ${explanation}` : note
}
