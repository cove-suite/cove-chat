import { create } from 'zustand';

import { PUSH_WORKER_URL } from '@/domains/push/lib/push-client';
import { isWails } from '@/utils/wails';

/** Chromium's install question. Other browsers never send it. */
interface InstallPrompt extends Event {
	prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** How this browser can install the app: ask it, explain the Share menu (iPhone, iPad), or not at all. */
export type InstallWay = 'ask' | 'share' | null;

export const usePwaStore = create<{ prompt: InstallPrompt | null }>(() => ({ prompt: null }));

/** Whether the page already runs as an installed app. */
export function isInstalled(): boolean {
	const standalone = (navigator as { standalone?: boolean }).standalone === true;
	return standalone || (window.matchMedia?.('(display-mode: standalone)').matches ?? false);
}

/** iPads say they are Macs, but no Mac has a touch screen. */
function isAppleTouch(): boolean {
	return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

export function installWay(prompt: InstallPrompt | null): InstallWay {
	if (isWails() || isInstalled()) return null;
	if (prompt) return 'ask';
	return isAppleTouch() ? 'share' : null;
}

/** Shows the browser's own install question. It can be used once; the browser sends a new one if it was declined. */
export async function askInstall(): Promise<void> {
	const { prompt } = usePwaStore.getState();
	usePwaStore.setState({ prompt: null });
	await prompt?.prompt();
}

/** The app's files this page has loaded, for the copy that opens without a connection. */
function loadedFiles(): string[] {
	const tags = [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[src], link[rel="stylesheet"], link[rel="modulepreload"]')];
	const urls = [...tags.map((el) => ('src' in el ? el.src : el.href)), ...performance.getEntriesByType('resource').map((r) => r.name)];
	return [...new Set(urls)].filter((u) => u.startsWith(`${window.location.origin}/`));
}

/** Registers the service worker once the page is quiet and has it keep the running version. */
async function keepOfflineCopy(): Promise<void> {
	try {
		await navigator.serviceWorker.register(PUSH_WORKER_URL);
		const { active } = await navigator.serviceWorker.ready;
		active?.postMessage({ type: 'cove-keep-app', files: loadedFiles() });
	} catch {
		// Private windows and plain http: the app simply needs a connection to open.
	}
}

/** Browser only; the desktop app is already installed and the dev server's files change all the time. */
export function startPwa(): void {
	if (isWails()) return;
	window.addEventListener('beforeinstallprompt', (e) => {
		e.preventDefault(); // Offered in Settings instead of a bar over the chat.
		usePwaStore.setState({ prompt: e as InstallPrompt });
	});
	window.addEventListener('appinstalled', () => usePwaStore.setState({ prompt: null }));
	if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
	const start = () => setTimeout(() => void keepOfflineCopy(), 4000);
	if (document.readyState === 'complete') start();
	else window.addEventListener('load', start, { once: true });
}
