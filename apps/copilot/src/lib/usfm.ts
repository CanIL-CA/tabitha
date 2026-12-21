import { split_decision_lines } from './decision_text'
import { BRIEF_HEADINGS_ENGLISH, lwc_info } from './lookups'
import { split_rendering_alternates } from './rendering_alternates'
import type { CopilotBriefHeadingsResult, CopilotBriefResult, CopilotBriefSection, CopilotDiscernResult, CopilotNote, CopilotResult, VerseReference } from '@tabitha/types'
import type { CopilotMode } from '#lib/types.js'

// Which brief sections one downloaded file holds, and whether it repeats the verse text.
export type BriefFile = {
	key: string
	sections: CopilotBriefSection[]
	verse_text: boolean
}

const SINGLE_BRIEF_FILE: BriefFile = {
	key: 'all',
	sections: ['semantic_notes', 'tnn_notes', 'cultural_background', 'image_keywords', 'consultant_decisions'],
	verse_text: true,
}

// One file per Paratext window, so each window opens on its own kind of advice.
export const BRIEF_SECTION_FILES: BriefFile[] = [
	{ key: 'tabitha', sections: ['semantic_notes', 'image_keywords', 'consultant_decisions'], verse_text: true },
	{ key: 'tnn', sections: ['tnn_notes'], verse_text: false },
	{ key: 'culture', sections: ['cultural_background'], verse_text: false },
]

type UsfmDocumentOptions = {
	book: string
	book_code: string
	mode: CopilotMode
	results: CopilotResult[]
	lwc: string
	headings?: CopilotBriefHeadingsResult
	file?: BriefFile
	show_english?: boolean
}

export function convert_to_usfm_document({ book, book_code, mode, results, lwc, headings, file, show_english }: UsfmDocumentOptions): string {
	const verse_lines = results.flatMap((result, i) => {
		const is_new_chapter = result.verse.chapter !== results[i - 1]?.verse.chapter
		const separator = is_new_chapter ? `\\c ${result.verse.chapter}` : '\\b'
		return [separator, convert_to_usfm({ result, lwc, headings, file, show_english })]
	})
	const range = format_range({ book, verses: results.map(result => result.verse) })
	const file_title = file ? (headings ?? BRIEF_HEADINGS_ENGLISH)[file.sections[0]] : undefined
	return [
		`\\id ${book_code} TaBiThA ${mode} notes${file_title ? ` - ${file_title}` : ''} - ${lwc} - ${range}`,
		'\\ide UTF-8',
		`\\h ${book}`,
		`\\toc1 TaBiThA Notes on ${book}`,
		`\\toc2 ${book}`,
		`\\toc3 ${book_code.toLowerCase().replace(/[a-z]/, letter => letter.toUpperCase())}`,
		`\\mt2 ${file_title ?? 'TaBiThA Translation Notes'}`,
		`\\mt1 ${book}`,
		...verse_lines,
	].join('\n')
}

type UsfmSectionFilesOptions = Omit<UsfmDocumentOptions, 'file'> & {
	lwc_code: string
}

export function convert_to_usfm_section_files({ lwc_code, ...document_options }: UsfmSectionFilesOptions): { filename: string, usfm: string }[] {
	return BRIEF_SECTION_FILES.map((file, i) => ({
		filename: `TB_${document_options.book_code}_section${i + 1}_${file.key}_${lwc_code}.usfm`,
		usfm: convert_to_usfm_document({ ...document_options, file }),
	}))
}

function format_range({ book, verses }: { book: string, verses: VerseReference[] }): string {
	const first = verses.at(0)
	const last = verses.at(-1)
	if (!first || !last) return book
	if (first.chapter !== last.chapter) return `${book} ${first.chapter}:${first.verse}-${last.chapter}:${last.verse}`
	if (first.verse !== last.verse) return `${book} ${first.chapter}:${first.verse}-${last.verse}`
	return `${book} ${first.chapter}:${first.verse}`
}

type UsfmVerseOptions = {
	result: CopilotResult
	lwc: string
	headings?: CopilotBriefHeadingsResult
	file?: BriefFile
	show_english?: boolean
}

export function convert_to_usfm({ result, lwc, headings, file, show_english }: UsfmVerseOptions): string {
	if (result.type === 'error') {
		return `\\p \\v ${result.verse.verse} Unexpected issue getting notes for this verse: ${result.error}`
	} else if (result.type === 'discern') {
		return convert_to_usfm_for_discern({ result, lwc, headings: headings ?? BRIEF_HEADINGS_ENGLISH })
	} else {
		return convert_to_usfm_for_brief({ result, lwc, headings: headings ?? BRIEF_HEADINGS_ENGLISH, file: file ?? SINGLE_BRIEF_FILE, show_english })
	}
}

type BriefSectionItem<S extends CopilotBriefSection> = CopilotBriefResult[S][number]

const BRIEF_SECTION_FORMATTERS: { [S in CopilotBriefSection]: (item: BriefSectionItem<S>) => string } = {
	semantic_notes: format_semantic_note,
	tnn_notes: format_tnn_note,
	cultural_background: ({ term, summary }) => `\\bd ${term}\\bd* — ${summary}`,
	image_keywords: keyword => keyword,
	consultant_decisions: ({ status, text }) => `\\bd ${status}\\bd* — ${split_decision_lines(text).join(' ')}`,
}

function format_brief_section<S extends CopilotBriefSection>({ result, section }: { result: CopilotBriefResult, section: S }): string[] {
	const items: BriefSectionItem<S>[] = result[section]
	return items.map(item => `\\li1 ${BRIEF_SECTION_FORMATTERS[section](item)}`)
}

function convert_to_usfm_for_brief({ result, lwc, headings, file, show_english }: { result: CopilotBriefResult, lwc: string, headings: CopilotBriefHeadingsResult, file: BriefFile, show_english?: boolean }): string {
	// A file holding one section is titled by that section, so its verses need no heading of their own.
	const show_headings = file.sections.length > 1
	const note_lines = file.sections.flatMap(section => {
		const lines = format_brief_section({ result, section })
		if (!lines.length) return []
		return show_headings ? [`\\s3 ${headings[section]}`, ...lines] : lines
	})

	if (!file.verse_text) {
		const empty_marker = note_lines.length ? '' : ' —'
		return [`\\p \\v ${result.verse.verse}${empty_marker}`, ...note_lines].join('\n')
	}

	// With English as the LWC, its text already is the English text.
	const english_text = show_english && lwc !== 'English' ? result.english_text : undefined
	return [
		...format_verse_text({ verse: result.verse, english_text, lwc_text: result.lwc_text, lwc }),
		...note_lines,
	].join('\n')
}

function format_verse_text({ verse, english_text, lwc_text, lwc }: { verse: VerseReference, english_text?: string, lwc_text?: string, lwc: string }): string[] {
	const english = english_text === undefined ? undefined : split_title({ text: english_text, lwc: 'English' })
	const lwc_verse = lwc_text === undefined ? undefined : split_title({ text: lwc_text, lwc })
	const titles = [english?.title, lwc_verse?.title].filter(title => title !== undefined)
	return [
		...titles.map(title => `\\s1 ${title}`),
		...english ? [`\\p \\v ${verse.verse} ${mark_implicit_text(english.body)}`] : [],
		...lwc_verse ? format_lwc_verse_text({ verse, body: lwc_verse.body, lwc, opens_verse: !english }) : [],
	]
}

// A verse offering a Literal and a Dynamic rendering inline is given twice, once whole in each rendering, so the translator can read both as full verses.
// Only the LWC text is split: beside it, the English text keeps its alternates inline.
function format_lwc_verse_text({ verse, body, lwc, opens_verse }: { verse: VerseReference, body: string, lwc: string, opens_verse: boolean }): string[] {
	const verse_marker = opens_verse ? `\\v ${verse.verse} ` : ''
	const renderings = split_rendering_alternates({ text: body, lwc })
	if (!renderings) return [`\\p ${verse_marker}${mark_implicit_text(body)}`]

	const reference = `${verse.book} ${verse.chapter}:${verse.verse}`
	return [
		`\\p ${verse_marker}[${reference} Literal Rendering] ${mark_implicit_text(renderings.literal)}`,
		'\\b',
		`\\p [${reference} Dynamic Rendering] ${mark_implicit_text(renderings.dynamic)}`,
	]
}

function convert_to_usfm_for_discern({ result, lwc, headings }: { result: CopilotDiscernResult, lwc: string, headings: CopilotBriefHeadingsResult }): string {
	return [
		...format_verse_text({ verse: result.verse, english_text: result.english_text, lwc_text: result.lwc_text, lwc }),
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
