import { describe, expect, it, vi } from 'vitest'
import { keyboard_shortcut_handler } from './keyboard_shortcuts.js'

// Vitest runs in Node, which has no KeyboardEvent, so build the few fields the handler reads.
const key_event = ({ key, ctrlKey = false, metaKey = false, shiftKey = false }: { key: string, ctrlKey?: boolean, metaKey?: boolean, shiftKey?: boolean }) => {
	const event = { key, ctrlKey, metaKey, shiftKey, target: null, preventDefault: vi.fn() }
	return event as typeof event & KeyboardEvent
}

describe('keyboard_shortcut_handler', () => {
	it('runs the action for ctrl and command and cancels the browser default', () => {
		const save = vi.fn()
		for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
			const event = key_event({ key: 'S', ...modifier })
			keyboard_shortcut_handler({ shortcuts: { 'ctrl+s': save } })(event)
			expect(event.preventDefault).toHaveBeenCalledOnce()
		}
		expect(save).toHaveBeenCalledTimes(2)
	})

	it('tells shift apart from the plain key', () => {
		const undo = vi.fn()
		const redo = vi.fn()
		const shortcuts = { 'ctrl+z': undo, 'ctrl+shift+z': redo }
		keyboard_shortcut_handler({ shortcuts })(key_event({ key: 'Z', ctrlKey: true, shiftKey: true }))
		expect(redo).toHaveBeenCalledOnce()
		expect(undo).not.toHaveBeenCalled()
	})

	it('ignores keys pressed without ctrl', () => {
		const save = vi.fn()
		const event = key_event({ key: 's' })
		keyboard_shortcut_handler({ shortcuts: { 'ctrl+s': save } })(event)
		expect(save).not.toHaveBeenCalled()
		expect(event.preventDefault).not.toHaveBeenCalled()
	})

	it('ignores ctrl keys with no action', () => {
		const event = key_event({ key: 'q', ctrlKey: true })
		keyboard_shortcut_handler({ shortcuts: { 'ctrl+s': vi.fn() } })(event)
		expect(event.preventDefault).not.toHaveBeenCalled()
	})
})
