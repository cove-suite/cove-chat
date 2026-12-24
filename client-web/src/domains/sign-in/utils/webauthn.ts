/** The WebAuthn JSON form (base64url for every byte field) to and from what `navigator.credentials` takes and returns. */

export function toBase64Url(buffer: ArrayBuffer | Uint8Array): string {
	const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
	const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

interface DescriptorJSON {
	id: string;
	type: PublicKeyCredentialType;
	transports?: AuthenticatorTransport[];
}

export interface CreationOptionsJSON {
	publicKey: Omit<PublicKeyCredentialCreationOptions, 'challenge' | 'user' | 'excludeCredentials'> & {
		challenge: string;
		user: { id: string; name: string; displayName: string };
		excludeCredentials?: DescriptorJSON[];
	};
}

export interface RequestOptionsJSON {
	publicKey: Omit<PublicKeyCredentialRequestOptions, 'challenge' | 'allowCredentials'> & {
		challenge: string;
		allowCredentials?: DescriptorJSON[];
	};
}

export interface CredentialJSON {
	id: string;
	rawId: string;
	type: string;
	authenticatorAttachment?: string;
	clientExtensionResults: AuthenticationExtensionsClientOutputs;
	response: {
		clientDataJSON: string;
		attestationObject?: string;
		transports?: string[];
		authenticatorData?: string;
		signature?: string;
		userHandle?: string;
	};
}

const descriptors = (list: DescriptorJSON[] | undefined) => list?.map((d) => ({ ...d, id: fromBase64Url(d.id) }));

export function creationOptions({ publicKey }: CreationOptionsJSON): PublicKeyCredentialCreationOptions {
	return {
		...publicKey,
		challenge: fromBase64Url(publicKey.challenge),
		user: { ...publicKey.user, id: fromBase64Url(publicKey.user.id) },
		excludeCredentials: descriptors(publicKey.excludeCredentials),
	};
}

export function requestOptions({ publicKey }: RequestOptionsJSON): PublicKeyCredentialRequestOptions {
	return {
		...publicKey,
		challenge: fromBase64Url(publicKey.challenge),
		allowCredentials: descriptors(publicKey.allowCredentials),
	};
}

export function credentialToJSON(credential: PublicKeyCredential): CredentialJSON {
	const response = credential.response as Partial<AuthenticatorAttestationResponse & AuthenticatorAssertionResponse> & AuthenticatorResponse;
	const json: CredentialJSON = {
		id: credential.id,
		rawId: toBase64Url(credential.rawId),
		type: credential.type,
		authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
		clientExtensionResults: credential.getClientExtensionResults(),
		response: { clientDataJSON: toBase64Url(response.clientDataJSON) },
	};
	if (response.attestationObject) {
		json.response.attestationObject = toBase64Url(response.attestationObject);
		json.response.transports = response.getTransports?.() ?? [];
	} else {
		json.response.authenticatorData = toBase64Url(response.authenticatorData!);
		json.response.signature = toBase64Url(response.signature!);
		if (response.userHandle) json.response.userHandle = toBase64Url(response.userHandle);
	}
	return json;
}

/** The person closed the browser's passkey prompt (or it timed out): nothing to report. */
export function isPromptClosed(err: unknown): boolean {
	const name = (err as { name?: unknown } | null)?.name;
	return name === 'NotAllowedError' || name === 'AbortError';
}

export async function createPasskey(options: CreationOptionsJSON): Promise<CredentialJSON> {
	return credentialToJSON((await navigator.credentials.create({ publicKey: creationOptions(options) })) as PublicKeyCredential);
}

export async function getPasskey(options: RequestOptionsJSON): Promise<CredentialJSON> {
	return credentialToJSON((await navigator.credentials.get({ publicKey: requestOptions(options) })) as PublicKeyCredential);
}

/** The key under `signin.` of the name a new passkey gets: a plugged-in or tapped key, else this device. */
export function passkeyDeviceKey(credential: CredentialJSON, userAgent = navigator.userAgent): string {
	const transports = credential.response.transports ?? [];
	if (credential.authenticatorAttachment === 'cross-platform' && transports.some((t) => t === 'usb' || t === 'nfc' || t === 'ble')) {
		return 'device_key';
	}
	if (/iPhone|iPod/.test(userAgent)) return 'device_iphone';
	if (/iPad/.test(userAgent)) return 'device_ipad';
	if (/Android/.test(userAgent)) return 'device_android';
	if (/Windows/.test(userAgent)) return 'device_windows';
	if (/Mac/.test(userAgent)) return 'device_mac';
	if (/Linux|CrOS/.test(userAgent)) return 'device_linux';
	return 'device_key';
}
