/** Chromium's install question. Other browsers never send it. */
export interface InstallPrompt extends Event {
	prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * The kept question and who to tell when it changes. In the entry chunk, because the browser sends it early and only
 * once; everything else about installing loads later.
 */
export const kept: { prompt: InstallPrompt | null; changed?: () => void } = { prompt: null };

export function setPrompt(prompt: InstallPrompt | null): void {
	kept.prompt = prompt;
	kept.changed?.();
}

export function catchInstallPrompt(): void {
	window.addEventListener('beforeinstallprompt', (e) => {
		e.preventDefault(); // Offered in Settings instead of a bar over the chat.
		setPrompt(e as InstallPrompt);
	});
	window.addEventListener('appinstalled', () => setPrompt(null));
}
