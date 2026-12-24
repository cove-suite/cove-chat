import { PUSH_WORKER_URL } from '@/domains/push/lib/push-client';
import { isWails } from '@/utils/wails';
import { kept, setPrompt, type InstallPrompt } from './install-prompt';

/** How this browser can install the app: ask it, explain the Share menu (iPhone, iPad), or not at all. */
export type InstallWay = 'ask' | 'share' | null;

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
	const { prompt } = kept;
	setPrompt(null);
	await prompt?.prompt();
}

/** The app's files this page has loaded, for the copy that opens without a connection. */
function loadedFiles(): string[] {
	const tags = [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[src], link[rel="stylesheet"], link[rel="modulepreload"]')];
	const urls = [...tags.map((el) => ('src' in el ? el.src : el.href)), ...performance.getEntriesByType('resource').map((r) => r.name)];
	return [...new Set(urls)].filter((u) => u.startsWith(`${window.location.origin}/`));
}

/** Registers the service worker and has it keep the running version. The dev server's files change all the time. */
export async function keepOfflineCopy(): Promise<void> {
	if (isWails() || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
	try {
		await navigator.serviceWorker.register(PUSH_WORKER_URL);
		const { active } = await navigator.serviceWorker.ready;
		active?.postMessage({ type: 'cove-keep-app', files: loadedFiles() });
	} catch {
		// Private windows and plain http: the app simply needs a connection to open.
	}
}
