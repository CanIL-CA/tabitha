// A ?text= link shows what it points at, even when that is nothing; without the param the box starts from the saved text
export function initial_text({ url_text, saved_text }: { url_text: string | null; saved_text: string }) {
	if (url_text === null) return { text: saved_text, run_check: false }
	return { text: url_text, run_check: url_text !== '' }
}
