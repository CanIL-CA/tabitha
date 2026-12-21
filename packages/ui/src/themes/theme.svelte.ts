import { themes, to_daisyui_theme, type Theme } from './themes'
import { THEME_KEY } from './theme_script'

// Undefined on the server, so no theme-controller radio renders checked: a checked radio's
// :has() selector outranks <html data-theme>, and would override the pre-paint theme script.
function get_initial_theme(): string | undefined {
	if (typeof window === 'undefined') return undefined
	const stored = localStorage.getItem(THEME_KEY)
	if (stored && themes.includes(stored as Theme)) return stored
	return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

class ThemeState {
	current = $state(get_initial_theme())

	set(new_theme: string) {
		this.current = new_theme

		if (typeof window === 'undefined') return

		localStorage.setItem(THEME_KEY, new_theme)
		without_transitions(() => {
			document.documentElement.dataset.theme = to_daisyui_theme(new_theme)
		})
	}
}

// Without this, every element with a transition (the 3-second row animations included) would
// fade slowly from the old theme's colors to the new one's.
function without_transitions(change: () => void) {
	const css = document.createElement('style')
	css.appendChild(
		document.createTextNode(
			`* {
			-webkit-transition: none !important;
			-moz-transition: none !important;
			-o-transition: none !important;
			-ms-transition: none !important;
			transition: none !important;
		}`,
		),
	)
	document.head.appendChild(css)

	change()

	// Reading a computed style makes the browser apply the change now, while transitions are still off.
	window.getComputedStyle(css).getPropertyValue('opacity')
	document.head.removeChild(css)
}

export const theme_state = new ThemeState()
export function set_theme(theme: string) {
	theme_state.set(theme)
}
