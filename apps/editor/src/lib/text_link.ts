// A link that opens the editor with this text prefilled; with no text it is the plain editor link
export function text_link({ page_url, text }: { page_url: string; text: string }) {
	const url = new URL(page_url)
	url.search = ''
	url.hash = ''
	if (text) url.searchParams.set('text', text)
	return url.href
}
