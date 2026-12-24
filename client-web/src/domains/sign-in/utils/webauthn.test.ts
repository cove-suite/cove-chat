import { describe, expect, it } from 'vitest';

import { creationOptions, credentialToJSON, fromBase64Url, isPromptClosed, passkeyDeviceKey, requestOptions, toBase64Url } from './webauthn';

const bytes = (...values: number[]) => new Uint8Array(values);

describe('webauthn JSON', () => {
	it('round-trips base64url without padding or + and /', () => {
		const all = new Uint8Array(256).map((_, i) => i);
		const text = toBase64Url(all.buffer);
		expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
		expect(fromBase64Url(text)).toEqual(all);
		expect(toBase64Url(bytes(251, 255))).toBe('-_8');
	});

	it('turns every byte field of the options into bytes and keeps the rest', () => {
		const create = creationOptions({
			publicKey: {
				rp: { id: 'x.test', name: 'Cove' },
				challenge: 'AQID',
				user: { id: 'BAU', name: 'sara', displayName: 'Sara' },
				pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
				excludeCredentials: [{ type: 'public-key', id: 'Bg' }],
			},
		});
		expect(create.challenge).toEqual(bytes(1, 2, 3));
		expect(create.user.id).toEqual(bytes(4, 5));
		expect(create.excludeCredentials![0].id).toEqual(bytes(6));
		expect(create.rp.id).toBe('x.test');
		const get = requestOptions({ publicKey: { challenge: 'AQID', userVerification: 'required' } });
		expect(get.challenge).toEqual(bytes(1, 2, 3));
		expect(get.allowCredentials).toBeUndefined();
	});

	it('writes both kinds of credential in the standard form', () => {
		const base = { id: 'Bg', rawId: bytes(6).buffer, type: 'public-key', authenticatorAttachment: 'platform', getClientExtensionResults: () => ({}) };
		const made = credentialToJSON({
			...base,
			response: { clientDataJSON: bytes(1).buffer, attestationObject: bytes(2).buffer, getTransports: () => ['internal'] },
		} as unknown as PublicKeyCredential);
		expect(made.response).toEqual({ clientDataJSON: 'AQ', attestationObject: 'Ag', transports: ['internal'] });
		expect(made.rawId).toBe('Bg');
		const used = credentialToJSON({
			...base,
			response: { clientDataJSON: bytes(1).buffer, authenticatorData: bytes(2).buffer, signature: bytes(3).buffer, userHandle: bytes(4).buffer },
		} as unknown as PublicKeyCredential);
		expect(used.response).toEqual({ clientDataJSON: 'AQ', authenticatorData: 'Ag', signature: 'Aw', userHandle: 'BA' });
	});

	it('knows a closed prompt and names the passkey after the device or key', () => {
		expect(isPromptClosed(new DOMException('x', 'NotAllowedError'))).toBe(true);
		expect(isPromptClosed(new DOMException('x', 'AbortError'))).toBe(true);
		expect(isPromptClosed(new DOMException('x', 'SecurityError'))).toBe(false);
		const made = (attachment: string, transports: string[]) => ({
			id: '',
			rawId: '',
			type: 'public-key',
			clientExtensionResults: {},
			authenticatorAttachment: attachment,
			response: { clientDataJSON: '', transports },
		});
		expect(passkeyDeviceKey(made('cross-platform', ['usb']), 'Windows NT')).toBe('device_key');
		expect(passkeyDeviceKey(made('platform', ['internal']), 'Mozilla (Windows NT 10.0)')).toBe('device_windows');
		expect(passkeyDeviceKey(made('platform', []), 'Mozilla (iPhone; CPU iPhone OS like Mac OS X)')).toBe('device_iphone');
		expect(passkeyDeviceKey(made('platform', []), 'Mozilla (Linux; Android 15)')).toBe('device_android');
		expect(passkeyDeviceKey(made('platform', []), 'Mozilla (Macintosh)')).toBe('device_mac');
		expect(passkeyDeviceKey(made('platform', []), 'Mozilla (X11; Linux x86_64)')).toBe('device_linux');
	});
});
