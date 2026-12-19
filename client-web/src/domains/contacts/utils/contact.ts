/** The decrypted body of a `contact` message (docs/api-standard.md, "Contact messages"). */
export interface ContactBody {
	v: 1;
	user_id: string;
	username: string;
	domain: string;
	/** Present only on the sender's own card, and only when they ticked it. */
	phone?: string;
	email?: string;
}

/** The private contact details of the signed-in person (`GET /api/me/contact-details`). Empty strings when not saved. */
export interface ContactDetails {
	phone: string;
	email: string;
}

/** What a person ticked to share on their own card. */
export interface FieldChoice {
	phone: boolean;
	email: boolean;
}

/** An account a card can be made for. */
export interface CardTarget {
	id: string;
	username: string;
	domain: string;
}

const MAX_FIELD = 254;

/**
 * Reads a decrypted contact body. Anything that is not a valid card (bad JSON, missing names) gives null, so a bubble
 * can show a plain "could not be shown" line.
 */
export function parseContactBody(text: string | undefined): ContactBody | null {
	if (!text) return null;
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return null;
	}
	if (!raw || typeof raw !== 'object') return null;
	const o = raw as Record<string, unknown>;
	if (o.v !== 1 || typeof o.user_id !== 'string' || typeof o.username !== 'string' || typeof o.domain !== 'string') return null;
	if (!o.user_id || !o.username || !o.domain) return null;
	const body: ContactBody = { v: 1, user_id: o.user_id, username: o.username, domain: o.domain };
	for (const k of ['phone', 'email'] as const) {
		const v = o[k];
		if (typeof v === 'string' && v && v.length <= MAX_FIELD) body[k] = v;
	}
	return body;
}

/**
 * The fields of an own card that can be offered: only what is saved. Anything not saved is not listed, so it can
 * never be ticked.
 */
export function offeredFields(details: ContactDetails | undefined): (keyof FieldChoice)[] {
	const out: (keyof FieldChoice)[] = [];
	if (details?.phone) out.push('phone');
	if (details?.email) out.push('email');
	return out;
}

/** Nothing ticked: the safe default (the account name alone is always on the card). */
export const NO_FIELDS: FieldChoice = { phone: false, email: false };

/**
 * Builds the JSON a `contact` message carries. Phone and email are included only for an own card, only when saved and
 * only when ticked; someone else's card never carries them.
 *
 * @param target - The account on the card.
 * @param own - Whether the card is the sender's own account.
 * @param details - The sender's saved details (own card only).
 * @param chosen - The ticked boxes (own card only).
 */
export function buildContactBody(target: CardTarget, own: boolean, details?: ContactDetails, chosen: FieldChoice = NO_FIELDS): string {
	const body: ContactBody = { v: 1, user_id: target.id, username: target.username, domain: target.domain };
	if (own && details) {
		if (chosen.phone && details.phone) body.phone = details.phone;
		if (chosen.email && details.email) body.email = details.email;
	}
	return JSON.stringify(body);
}

/** `name@domain` for an account of another server, the plain name for one of this server. */
export function shownAddress(username: string, domain: string, ownDomain: string | undefined): string {
	return !domain || domain === ownDomain ? username : `${username}@${domain}`;
}

/** The one muted line under the name on a card bubble; `self` is "Your card" (the bubble translates it). */
export type CardSubline = { kind: 'server' | 'phone'; value: string } | { kind: 'self'; value?: undefined } | null;

/**
 * Picks the muted line of a card bubble: the other server's name, else a received card's shared phone, else "Your
 * card", else nothing. This server's own name is never shown.
 */
export function cardSubline(o: { deleted: boolean; remote: boolean; domain: string; ownDomain: string | undefined; mine: boolean; received: boolean; phone?: string }): CardSubline {
	if (o.deleted) return null;
	if (o.remote && o.domain && o.domain !== o.ownDomain) return { kind: 'server', value: o.domain };
	if (o.received && o.phone) return { kind: 'phone', value: o.phone };
	if (o.mine) return { kind: 'self' };
	return null;
}

/** The `tel:` link of a stored phone number (digits and a leading plus only). */
export function telHref(phone: string): string {
	return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

/** The `mailto:` link of an email address. */
export function mailHref(email: string): string {
	return `mailto:${email}`;
}

/** A plain-text line for the chat list, the reply quote and exports: the name on the card. */
export function contactSummary(text: string | undefined): string {
	return parseContactBody(text)?.username ?? '';
}

/** Whether a phone number is acceptable: 5 to 20 characters of digits, spaces, `+`, `-` and brackets, with 4 to 15 digits. Empty is fine (it clears the number). */
export function validPhone(raw: string): boolean {
	const v = raw.trim();
	if (v === '') return true;
	if (v.length < 5 || v.length > 20 || !/^\+?[\d\s\-()]+$/.test(v)) return false;
	const digits = v.replace(/\D/g, '').length;
	return digits >= 4 && digits <= 15;
}

/** Whether an email address looks right: one `@`, something on both sides, a dot in the domain, no spaces, at most 254 characters. Empty is fine. */
export function validEmail(raw: string): boolean {
	const v = raw.trim();
	if (v === '') return true;
	return v.length <= MAX_FIELD && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]+$/.test(v);
}
