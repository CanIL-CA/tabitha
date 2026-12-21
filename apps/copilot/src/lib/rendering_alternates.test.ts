import { describe, expect, test } from 'vitest'
import { split_rendering_alternates } from './rendering_alternates'

describe('split_rendering_alternates', () => {
	test('gives the common text in both renderings, around the alternatives', () => {
		const text = "(Literal) An elder has to be only one wife's husband. (Dynamic) An elder has to be faithful to his wife. (End of Alternates) That elder's children have to believe in Jesus."

		expect(split_rendering_alternates({ text, lwc: 'English' })).toEqual({
			literal: "An elder has to be only one wife's husband. That elder's children have to believe in Jesus.",
			dynamic: "An elder has to be faithful to his wife. That elder's children have to believe in Jesus.",
		})
	})

	test('makes one all-literal and one all-dynamic verse from several groups', () => {
		const text = '(Literal) The message is that God is light. (Dynamic) The message is that God is good and pure. (Literal) There is no darkness in God. (Dynamic) God never does evil things.'

		expect(split_rendering_alternates({ text, lwc: 'English' })).toEqual({
			literal: 'The message is that God is light. There is no darkness in God.',
			dynamic: 'The message is that God is good and pure. God never does evil things.',
		})
	})

	test('keeps a rendering together when it spans several labels', () => {
		const text = "(Literal) Don't let the test of fire surprise you. (Dynamic) Don't let the terrible trouble surprise you. (Dynamic) That trouble is a test. (End of Alternates) So don't think it's strange."

		expect(split_rendering_alternates({ text, lwc: 'English' })).toEqual({
			literal: "Don't let the test of fire surprise you. So don't think it's strange.",
			dynamic: "Don't let the terrible trouble surprise you. That trouble is a test. So don't think it's strange.",
		})
	})

	test('splits Indonesian, keeping supplied words', () => {
		const text = 'Dia harus tidak cepat menjadi marah. (Terjemahan Harafiah) Dia harus tidak minum terlalu banyak anggur. (Terjemahan Dinamis) Dia harus tidak minum terlalu banyak alkohol. (Akhir Alternatif) Dia harus tidak mengambil uang <<dari orang-orang>>.'

		expect(split_rendering_alternates({ text, lwc: 'Indonesian' })).toEqual({
			literal: 'Dia harus tidak cepat menjadi marah. Dia harus tidak minum terlalu banyak anggur. Dia harus tidak mengambil uang <<dari orang-orang>>.',
			dynamic: 'Dia harus tidak cepat menjadi marah. Dia harus tidak minum terlalu banyak alkohol. Dia harus tidak mengambil uang <<dari orang-orang>>.',
		})
	})

	test('splits Swahili, where each alternative is wrapped and may hold supplied words', () => {
		const text = '<Literal: Lazima mzee awe mume wa mke mmoja pekee.> <Dynamic: Lazima mzee awe maminifu kwa mke wake.> Lazima watoto wake wamwaminie <<Yesu>>.'

		expect(split_rendering_alternates({ text, lwc: 'Swahili' })).toEqual({
			literal: 'Lazima mzee awe mume wa mke mmoja pekee. Lazima watoto wake wamwaminie <<Yesu>>.',
			dynamic: 'Lazima mzee awe maminifu kwa mke wake. Lazima watoto wake wamwaminie <<Yesu>>.',
		})
	})

	test('splits alternatives inside a sentence when the end label closes them', () => {
		const text = 'Sinabi niya <Literal na kahalili:>, "Ginawa ng Panginoon na magalak ang aking puso <Dinamikong alternatibo:>, "Ginawa ng Panginoon na magalak ako <Katapusan ng mga kahalili>. At ginawa niyang maging napakalakas ako.'

		expect(split_rendering_alternates({ text, lwc: 'Tagalog' })).toEqual({
			literal: 'Sinabi niya, "Ginawa ng Panginoon na magalak ang aking puso. At ginawa niyang maging napakalakas ako.',
			dynamic: 'Sinabi niya, "Ginawa ng Panginoon na magalak ako. At ginawa niyang maging napakalakas ako.',
		})
	})

	test.each([
		['no alternatives', 'English', 'An elder has to be blameless.'],
		['an LWC with no known labels', 'French', '(Literal) Un ancien. (Dynamic) Un responsable.'],
		['alternatives inside a sentence that no end label closes', 'English', 'If a person claims (Literal) That he is in God (Dynamic) That a person is united with God, he has to also act like Jesus acted.'],
		['a Dynamic rendering with no Literal one', 'English', 'May you have mercy and peace. (Dynamic) May God be very merciful to you.'],
		['a Dynamic rendering before its Literal one', 'English', '(Dynamic) You were faithful with a little money. (Literal) You were faithful with a small thing.'],
		['meaning alternatives beside rendering ones', 'English', '(Literal) Peter said they should be baptized. (Dynamic) Peter said they should be baptized because they believed. (Primary) Then they were baptized. (Alternate 1) Then he baptized them. (End of Alternates)'],
	])('leaves the verse unsplit for %s', (_, lwc, text) => {
		expect(split_rendering_alternates({ text, lwc })).toBeUndefined()
	})

	test('leaves Swahili unsplit when a wrapped alternative holds nested supplied words', () => {
		const text = '<Literal: Arkipo, <<anayehubiri <<Injili>> nasi>>.> <Dynamic: Arkipo, kama askari.> Tunasalimia kanisa.'

		expect(split_rendering_alternates({ text, lwc: 'Swahili' })).toBeUndefined()
	})

	// Timing is the outcome here: CodeQL flagged the wrapped-alternative pattern for exponential backtracking.
	test('reads a long run of supplied-word brackets quickly', () => {
		const text = `<Literal:<<${'>><<'.repeat(26)}`

		const start = performance.now()
		split_rendering_alternates({ text, lwc: 'Swahili' })

		expect(performance.now() - start).toBeLessThan(100)
	})
})
