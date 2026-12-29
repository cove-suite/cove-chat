export type LinkChoice = 'app' | 'browser';

const KEY = 'cove_link_choice';

export function rememberedChoice(): LinkChoice | null {
	try {
		const value = localStorage.getItem(KEY);
		return value === 'app' || value === 'browser' ? value : null;
	} catch {
		return null;
	}
}

export function rememberChoice(choice: LinkChoice | null): void {
	try {
		if (choice) localStorage.setItem(KEY, choice);
		else localStorage.removeItem(KEY);
	} catch {
		// Storage is off: the page asks again next time.
	}
}

export function isPhone(userAgent: string = navigator.userAgent): boolean {
	return /iPhone|iPod|Android.*Mobile|Mobile.*Firefox|Windows Phone/.test(userAgent);
}

/**
 * Whether to offer "Open in the app" before going on: on a phone, and on a computer only when nobody is signed in.
 * Never inside the desktop app or an installed web app, and not once "continue in the browser" was remembered.
 */
export function offersApp(at: { wails: boolean; installed: boolean; phone: boolean; signedIn: boolean; choice: LinkChoice | null }): boolean {
	if (at.wails || at.installed || at.choice === 'browser') return false;
	return at.phone || !at.signedIn;
}

export const openAddress = (url: string) => window.location.assign(url);
