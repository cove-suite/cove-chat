/** The words sent with a file, from its decrypted description. */
export function captionOf(text: string | undefined): string | undefined {
	if (!text?.includes('"caption":')) return undefined;
	try {
		return (JSON.parse(text) as { caption?: string }).caption || undefined;
	} catch {
		return undefined;
	}
}
