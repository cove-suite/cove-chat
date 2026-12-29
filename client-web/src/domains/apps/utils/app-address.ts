const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

/**
 * The origin of the app server an admin typed, or null. A host with an optional port, with or without `https://`;
 * no path or user name, and plain http only for this computer.
 */
export function parseAppAddress(input: string): string | null {
	const text = input.trim();
	if (/[\s\\?#@]/.test(text)) return null;
	const match = /^(?:(https?):\/\/)?([^/]+)\/?$/i.exec(text);
	if (!match) return null;
	try {
		const url = new URL(`${match[1] ?? 'https'}://${match[2]}`);
		if (url.protocol === 'http:' && !LOOPBACK.includes(url.hostname)) return null;
		return url.hostname && url.port !== '0' ? url.origin : null;
	} catch {
		return null;
	}
}

/** The page of the app that starts the connection, told which Cove server asks. */
export function appConnectUrl(origin: string, connectPath: string, server: string): string | null {
	if (!/^\/(?!\/)[A-Za-z0-9/_.-]*$/.test(connectPath)) return null;
	return `${origin}${connectPath}?server=${encodeURIComponent(server)}`;
}
