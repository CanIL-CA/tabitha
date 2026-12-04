type UsageGapsOptions = {
	categories: readonly (string | null | undefined)[]
	usages: readonly string[]
	/** Where the usages begin in the categories, e.g. 1 for adjectives, whose first category is the semantic one */
	offset: number
}

type UsageGap = {
	slot: number
	value: string
}

/** The usages that have no answer yet, each with the answer to give it: an unclicked usage is a `never` */
export function usage_gaps({ categories, usages, offset }: UsageGapsOptions): UsageGap[] {
	return usages.flatMap((usage, position) => {
		const slot = position + offset
		return categories[slot] ? [] : [{ slot, value: `never ${usage}` }]
	})
}
