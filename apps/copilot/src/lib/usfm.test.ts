import { describe, expect, test } from 'vitest'
import { convert_to_usfm, convert_to_usfm_document, convert_to_usfm_section_files } from './usfm'
import { BRIEF_HEADINGS_ENGLISH } from './lookups'
import type { CopilotBriefResult, CopilotDiscernResult, CopilotErrorResult, CopilotResult, VerseReference } from '@tabitha/types'

const verse: VerseReference = { book: 'Genesis', chapter: 1, verse: 1 }

function discern_result(overrides: Partial<CopilotDiscernResult> = {}): CopilotResult {
	return {
		type: 'discern',
		verse,
		english_text: 'In the beginning God created the heavens and the earth.',
		notes: [],
		...overrides,
	}
}
function brief_result(overrides: Partial<CopilotBriefResult> = {}): CopilotResult {
	return {
		type: 'brief',
		verse,
		english_text: 'In the beginning God created the heavens and the earth.',
		lwc_text: 'In the beginning God created the heavens and the earth.',
		semantic_notes: [],
		tnn_available: true,
		tnn_notes: [],
		cultural_background: [],
		image_keywords: [],
		consultant_decisions: [],
		...overrides,
	}
}
function error_result(overrides: Partial<CopilotErrorResult> = {}): CopilotResult {
	return {
		type: 'error',
		verse,
		error: 'An error occurred',
		...overrides,
	}
}

describe('convert_to_usfm', () => {
	test('renders an error line when the result has an error', async () => {
		const sfm = await convert_to_usfm({ result: error_result({ error: 'no text' }), lwc: 'English' })

		expect(sfm).toBe('\\p \\v 1 Unexpected issue getting notes for this verse: no text')
	})

	test('discern - renders only the verse when there are no notes', () => {
		const sfm = convert_to_usfm({ result: discern_result(), lwc: 'English' })

		expect(sfm).toBe('\\p \\v 1 In the beginning God created the heavens and the earth.')
	})

	test('discern - formats the verse and notes like brief, with an extra \\p line for the LWC text', () => {
		const result = discern_result({
			english_text: 'Title: Creation. In the beginning God created <<everything>>.',
			lwc_text: 'Kichwa: Uumbaji. Na mwanzo Mungu aliumba <<kila kitu>>.',
			notes: [
				{ meaning: 'Meaning one.', check: 'Check one.', quoted_text: 'beginning', trigger: { name: 'trigger-1', node_id: '1', flags: [], weight: 1 } },
				{ meaning: 'Meaning two.', check: 'Check two.', quoted_text: '', trigger: { name: 'trigger-2', node_id: '2', flags: [], weight: 1 } },
			],
		})

		const sfm = convert_to_usfm({ result, lwc: 'Swahili' })

		expect(sfm).toBe([
			'\\s1 Creation',
			'\\s1 Uumbaji',
			'\\p \\v 1 In the beginning God created \\add <<everything>>\\add*.',
			'\\p Na mwanzo Mungu aliumba \\add <<kila kitu>>\\add*.',
			`\\s3 ${BRIEF_HEADINGS_ENGLISH.semantic_notes}`,
			'\\li1 \\it trigger-1:\\it* \\bd “beginning”\\bd* — Meaning one. Check one.',
			'\\li1 \\it trigger-2:\\it* Meaning two. Check two.',
		].join('\n'))
	})

	test('discern - keeps rendering alternatives inline in the English text but gives the LWC verse once whole in each rendering', () => {
		const result = discern_result({
			english_text: "(Literal) Jacob's tents. (Dynamic) Jacob's descendants. (End of Alternates) Even so.",
			lwc_text: '(Terjemahan Harafiah) Kemah Yakub. (Terjemahan Dinamis) Keturunan Yakub. (Akhir Alternatif) Meskipun begitu.',
		})

		const sfm = convert_to_usfm({ result, lwc: 'Indonesian' })

		expect(sfm).toBe([
			"\\p \\v 1 (Literal) Jacob's tents. (Dynamic) Jacob's descendants. (End of Alternates) Even so.",
			'\\p [Genesis 1:1 Literal Rendering] Kemah Yakub. Meskipun begitu.',
			'\\b',
			'\\p [Genesis 1:1 Dynamic Rendering] Keturunan Yakub. Meskipun begitu.',
		].join('\n'))
	})

	test('brief - renders only the verse when every section is empty', () => {
		const sfm = convert_to_usfm({ result: brief_result({ tnn_available: false }), lwc: 'English' })

		expect(sfm).toBe('\\p \\v 1 In the beginning God created the heavens and the earth.')
	})

	test('brief - turns a leading title into a section heading', () => {
		const lwc_text = 'Title: God continues warning the priests. The LORD says, “Priests, listen now.'
		const sfm = convert_to_usfm({ result: brief_result({ lwc_text }), lwc: 'English' })

		expect(sfm).toBe([
			'\\s1 God continues warning the priests',
			'\\p \\v 1 The LORD says, “Priests, listen now.',
		].join('\n'))
	})

	test('brief - uses the title tag of the LWC', () => {
		const lwc_text = 'Judul: Allah terus memperingatkan para imam. TUHAN berkata.'
		const sfm = convert_to_usfm({ result: brief_result({ lwc_text }), lwc: 'Indonesian' })

		expect(sfm).toBe([
			'\\s1 Allah terus memperingatkan para imam',
			'\\p \\v 1 TUHAN berkata.',
		].join('\n'))
	})

	test('brief - wraps supplied words in \\add, keeping their brackets', () => {
		const lwc_text = 'The LORD Almighty says these things <<to you>>.'
		const sfm = convert_to_usfm({ result: brief_result({ lwc_text }), lwc: 'English' })

		expect(sfm).toBe('\\p \\v 1 The LORD Almighty says these things \\add <<to you>>\\add*.')
	})

	test('brief - gives a verse with rendering alternatives once whole in each rendering', () => {
		const lwc_text = "(Literal) Jacob's tents. (Dynamic) Jacob's descendants. (End of Alternates) Even so."
		const sfm = convert_to_usfm({ result: brief_result({ lwc_text }), lwc: 'English' })

		expect(sfm).toBe([
			"\\p \\v 1 [Genesis 1:1 Literal Rendering] Jacob's tents. Even so.",
			'\\b',
			"\\p [Genesis 1:1 Dynamic Rendering] Jacob's descendants. Even so.",
		].join('\n'))
	})

	test('brief - with English shown, keeps rendering alternatives inline in the English text but gives the LWC verse once whole in each rendering', () => {
		const result = brief_result({
			english_text: "Title: Jacob. (Literal) Jacob's tents. (Dynamic) Jacob's descendants. (End of Alternates) Even so.",
			lwc_text: 'Judul: Yakub. (Terjemahan Harafiah) Kemah Yakub. (Terjemahan Dinamis) Keturunan Yakub. (Akhir Alternatif) Meskipun begitu.',
		})

		const sfm = convert_to_usfm({ result, lwc: 'Indonesian', show_english: true })

		expect(sfm).toBe([
			'\\s1 Jacob',
			'\\s1 Yakub',
			"\\p \\v 1 (Literal) Jacob's tents. (Dynamic) Jacob's descendants. (End of Alternates) Even so.",
			'\\p [Genesis 1:1 Literal Rendering] Kemah Yakub. Meskipun begitu.',
			'\\b',
			'\\p [Genesis 1:1 Dynamic Rendering] Keturunan Yakub. Meskipun begitu.',
		].join('\n'))
	})

	test('brief - gives the English text only once when English is the LWC', () => {
		const sfm = convert_to_usfm({ result: brief_result(), lwc: 'English', show_english: true })

		expect(sfm).toBe('\\p \\v 1 In the beginning God created the heavens and the earth.')
	})

	test('brief - leaves the English text out of the files without verse text', () => {
		const result = brief_result({ lwc_text: 'Pada mulanya Allah menciptakan langit dan bumi.', tnn_notes: ['A note.'] })
		const [, tnn_file] = convert_to_usfm_section_files({ book: 'Genesis', book_code: 'GEN', mode: 'brief', results: [result], lwc: 'Indonesian', lwc_code: 'ind', show_english: true })

		expect(tnn_file.usfm).not.toContain('In the beginning')
	})

	test.each([
		['And now: The word is a time word.', '\\bd And now\\bd* — The word is a time word.'],
		['the LORD of Hosts -- Translate this the same way.', '\\bd the LORD of Hosts\\bd* — Translate this the same way.'],
		['In 2:10 the BSB adds "then".', 'In 2:10 the BSB adds "then".'],
		['The Hebrew text uses singular pronouns in these verses here: consider plural.', 'The Hebrew text uses singular pronouns in these verses here: consider plural.'],
	])('brief - bolds a short headword that opens a translator note: %s', (note, expected) => {
		const sfm = convert_to_usfm({ result: brief_result({ tnn_notes: [note] }), lwc: 'English' })

		expect(sfm.split('\n').at(-1)).toBe(`\\li1 ${expected}`)
	})

	test('brief - renders one \\li1 per note under a \\s3 heading per section', () => {
		const result = brief_result({
			semantic_notes: [
				{ meaning: 'Meaning one.', check: 'Check one.', quoted_text: 'one Father <<, who is the LORD,>>?', trigger: { name: 'Rhetorical Question', node_id: '1', flags: [], weight: 1 } },
				{ meaning: 'Meaning two.', check: 'Check two.', quoted_text: '', trigger: { name: 'TAMP', node_id: '2', flags: [], weight: 1 } },
			],
			tnn_notes: ['tnn note one.', 'tnn note two.'],
			cultural_background: [
				{ term: 'cultural one', summary: 'summary one' },
			],
			image_keywords: ['keyword one'],
			consultant_decisions: [
				{ status: 'CONFLICT', text: 'decision one' },
			],
		})
		const sfm = convert_to_usfm({ result, lwc: 'English' })

		expect(sfm).toBe([
			'\\p \\v 1 In the beginning God created the heavens and the earth.',
			`\\s3 ${BRIEF_HEADINGS_ENGLISH.semantic_notes}`,
			'\\li1 \\it Rhetorical Question:\\it* \\bd “one Father \\+add <<, who is the LORD,>>\\+add*?”\\bd* — Meaning one. Check one.',
			'\\li1 \\it TAMP:\\it* Meaning two. Check two.',
			`\\s3 ${BRIEF_HEADINGS_ENGLISH.tnn_notes}`,
			'\\li1 tnn note one.',
			'\\li1 tnn note two.',
			`\\s3 ${BRIEF_HEADINGS_ENGLISH.cultural_background}`,
			'\\li1 \\bd cultural one\\bd* — summary one',
			`\\s3 ${BRIEF_HEADINGS_ENGLISH.image_keywords}`,
			'\\li1 keyword one',
			`\\s3 ${BRIEF_HEADINGS_ENGLISH.consultant_decisions}`,
			'\\li1 \\bd CONFLICT\\bd* — decision one',
		].join('\n'))
	})
})

describe('convert_to_usfm_document', () => {
	const document_options = { book: 'Genesis', book_code: 'GEN', mode: 'brief', lwc: 'English' } as const

	test('starts with the identification and title block', () => {
		const results = [
			error_result({ verse: { book: 'Genesis', chapter: 2, verse: 1 } }),
			error_result({ verse: { book: 'Genesis', chapter: 2, verse: 17 } }),
		]
		const usfm = convert_to_usfm_document({ ...document_options, results })
		expect(usfm.split('\n').slice(0, 9)).toEqual([
			'\\id GEN TaBiThA brief notes - English - Genesis 2:1-17',
			'\\ide UTF-8',
			'\\h Genesis',
			'\\toc1 TaBiThA Notes on Genesis',
			'\\toc2 Genesis',
			'\\toc3 Gen',
			'\\mt2 TaBiThA Translation Notes',
			'\\mt1 Genesis',
			'\\c 2',
		])
	})

	test('names a range across chapters with both chapter numbers', () => {
		const results = [
			error_result({ verse: { book: '1 Samuel', chapter: 1, verse: 1 } }),
			error_result({ verse: { book: '1 Samuel', chapter: 3, verse: 21 } }),
		]
		const [id_line, , , , , toc3_line] = convert_to_usfm_document({ ...document_options, book: '1 Samuel', book_code: '1SA', results }).split('\n')
		expect(id_line).toBe('\\id 1SA TaBiThA brief notes - English - 1 Samuel 1:1-3:21')
		expect(toc3_line).toBe('\\toc3 1Sa')
	})

	test('marks each new chapter and separates verses within a chapter with \\b', () => {
		const results = [
			error_result({ verse: { book: 'Genesis', chapter: 1, verse: 30 } }),
			error_result({ verse: { book: 'Genesis', chapter: 1, verse: 31 } }),
			error_result({ verse: { book: 'Genesis', chapter: 2, verse: 1 } }),
		]
		const body = convert_to_usfm_document({ ...document_options, results }).split('\n').slice(8)
		expect(body).toEqual([
			'\\c 1',
			'\\p \\v 30 Unexpected issue getting notes for this verse: An error occurred',
			'\\b',
			'\\p \\v 31 Unexpected issue getting notes for this verse: An error occurred',
			'\\c 2',
			'\\p \\v 1 Unexpected issue getting notes for this verse: An error occurred',
		])
	})
})

describe('convert_to_usfm_section_files', () => {
	const document_options = { book: 'Titus', book_code: 'TIT', mode: 'brief', lwc: 'English', lwc_code: 'ENG' } as const
	const titus = (verse: number): VerseReference => ({ book: 'Titus', chapter: 2, verse })
	const full_result = brief_result({
		verse: titus(7),
		lwc_text: 'Title: Be an example. Show them how to do good works.',
		semantic_notes: [{ meaning: 'Meaning one.', check: 'Check one.', quoted_text: '', trigger: { name: 'Imperative', node_id: '1', flags: [], weight: 1 } }],
		tnn_notes: ['a model: A pattern to copy.'],
		cultural_background: [{ term: 'elders', summary: 'Respected leaders.' }],
		image_keywords: ['teacher'],
		consultant_decisions: [{ status: 'CONFLICT', text: 'decision one' }],
	})

	function verse_lines(usfm: string): string[] {
		return usfm.split('\n').slice(9)
	}

	test('names one file per section, numbered, with the book and LWC codes', () => {
		const files = convert_to_usfm_section_files({ ...document_options, results: [full_result] })

		expect(files.map(file => file.filename)).toEqual([
			'TB_TIT_section1_tabitha_ENG.usfm',
			'TB_TIT_section2_tnn_ENG.usfm',
			'TB_TIT_section3_culture_ENG.usfm',
		])
	})

	test('titles each file by its section', () => {
		const files = convert_to_usfm_section_files({ ...document_options, results: [full_result] })

		const titles = files.map(({ usfm }) => usfm.split('\n').find(line => line.startsWith('\\mt2')))
		expect(titles).toEqual([
			`\\mt2 ${BRIEF_HEADINGS_ENGLISH.semantic_notes}`,
			`\\mt2 ${BRIEF_HEADINGS_ENGLISH.tnn_notes}`,
			`\\mt2 ${BRIEF_HEADINGS_ENGLISH.cultural_background}`,
		])
	})

	test('the TaBiThA file keeps the verse text and its own sections under headings', () => {
		const [tabitha_file] = convert_to_usfm_section_files({ ...document_options, results: [full_result] })

		expect(verse_lines(tabitha_file.usfm)).toEqual([
			'\\s1 Be an example',
			'\\p \\v 7 Show them how to do good works.',
			`\\s3 ${BRIEF_HEADINGS_ENGLISH.semantic_notes}`,
			'\\li1 \\it Imperative:\\it* Meaning one. Check one.',
			`\\s3 ${BRIEF_HEADINGS_ENGLISH.image_keywords}`,
			'\\li1 teacher',
			`\\s3 ${BRIEF_HEADINGS_ENGLISH.consultant_decisions}`,
			'\\li1 \\bd CONFLICT\\bd* — decision one',
		])
	})

	test('the TNN and cultural files start each verse with its notes, without verse text or headings', () => {
		const [, tnn_file, culture_file] = convert_to_usfm_section_files({ ...document_options, results: [full_result] })

		expect(verse_lines(tnn_file.usfm)).toEqual([
			'\\p \\v 7',
			'\\li1 \\bd a model\\bd* — A pattern to copy.',
		])
		expect(verse_lines(culture_file.usfm)).toEqual([
			'\\p \\v 7',
			'\\li1 \\bd elders\\bd* — Respected leaders.',
		])
	})

	test('a verse with nothing for a section still gets its verse number, marked with a dash', () => {
		const results = [full_result, brief_result({ verse: titus(8), lwc_text: 'Speak sound words.' })]

		const [, tnn_file] = convert_to_usfm_section_files({ ...document_options, results })

		expect(verse_lines(tnn_file.usfm).slice(-2)).toEqual(['\\b', '\\p \\v 8 —'])
	})
})
