const WORKERD_VERSION_PATTERN = /\bworkerd@1\.(\d{4})(\d{2})(\d{2})\.\d+/g

// A Worker's compatibility_date must not be later than the workerd that runs it locally, and
// the lockfile can hold several workerd versions (the vite plugin nests its own), so the
// oldest one is the safe bound.
export function newest_supported_compat_date({ lockfile_text }: { lockfile_text: string }): string | null {
	const dates = [...lockfile_text.matchAll(WORKERD_VERSION_PATTERN)].map(([, year, month, day]) => `${year}-${month}-${day}`)
	if (dates.length === 0) return null
	return dates.reduce((oldest, date) => date < oldest ? date : oldest)
}

export function target_compat_date({ today, lockfile_text }: { today: string, lockfile_text: string }): { date: string, is_capped: boolean } {
	const cap = newest_supported_compat_date({ lockfile_text })
	if (cap === null || cap >= today) return { date: today, is_capped: false }
	return { date: cap, is_capped: true }
}
