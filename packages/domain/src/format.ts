import type { Reference } from '@tabitha/types'

export type LocaleSettings = {
	locale: string
	time_zone: string
}

export function format_datetime({ date, locale, time_zone }: { date: Date } & LocaleSettings): string {
	return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: time_zone }).format(date)
}

export function format_time({ date, locale, time_zone }: { date: Date } & LocaleSettings): string {
	return new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: time_zone }).format(date)
}

export function format_count({ count, locale }: { count: number, locale: string }): string {
	return new Intl.NumberFormat(locale).format(count)
}

export function format_reference({ id_primary, id_secondary, id_tertiary }: Reference): string {
	return `${id_primary} ${id_secondary}:${id_tertiary}`
}
