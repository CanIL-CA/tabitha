import { createInterface } from 'node:readline/promises'

// On Windows, Bun's own confirm() answered a second question "no" without waiting for input.
// readline reads a whole line, CRLF included.

/** Asks one question on the terminal and returns the trimmed answer, or `fallback` when it's blank. */
export async function ask({ question, fallback = '' }: {
	question: string
	fallback?: string
}): Promise<string> {
	const terminal = createInterface({ input: process.stdin, output: process.stdout })
	try {
		const suffix = fallback ? ` (${fallback})` : ''
		const answer = (await terminal.question(`${question}${suffix} `)).trim()
		return answer || fallback
	} finally {
		terminal.close()
	}
}

/** Asks a yes/no question; a blank answer means no. */
export async function ask_yes_no({ question }: {
	question: string
}): Promise<boolean> {
	return is_yes(await ask({ question: `${question} [y/N]` }))
}

export function is_yes(answer: string): boolean {
	return /^y(es)?$/i.test(answer.trim())
}
