type KeyboardShortcutsOptions = {
	/** Keyed like `ctrl+s` or `ctrl+shift+z`; `ctrl` also matches the Mac command key. */
	readonly shortcuts: Record<string, () => void>
	readonly ignore_in_text_fields?: boolean
}

const describe_shortcut = (event: KeyboardEvent): string =>
	`ctrl+${event.shiftKey ? 'shift+' : ''}${event.key.toLowerCase()}`

const is_in_text_field = (event: KeyboardEvent): boolean =>
	event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement

/** Returns a keydown handler that runs the action for the pressed ctrl shortcut, if any, and cancels the browser's own handling of it. */
export const keyboard_shortcut_handler = ({ shortcuts, ignore_in_text_fields = false }: KeyboardShortcutsOptions) => (event: KeyboardEvent): void => {
	if (!event.ctrlKey && !event.metaKey) return
	if (ignore_in_text_fields && is_in_text_field(event)) return

	const action = shortcuts[describe_shortcut(event)]
	if (!action) return

	event.preventDefault()
	action()
}
