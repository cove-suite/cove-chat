/** Types and pure helpers of SOS and emergency contacts (docs/api-standard.md, "SOS messages"). */

export type SosStatus = 'active' | 'safe' | 'cancelled' | 'ended';

/**
 * The live state of an `sos` message as listed by the server (`sos_state`) or pushed as `sos_update`. For an alert it
 * has an `id` and one of the four statuses. For an emergency-contact request (`kind: 'contact_request'`) `user_id` is
 * who asked and the status is `waiting`, `accepted` or `closed`.
 */
export interface SosState {
	id?: string;
	kind?: 'contact_request' | '';
	user_id: string;
	status: SosStatus | 'waiting' | 'accepted' | 'closed';
	started_at: string;
	expires_at?: string;
	ended_at?: string;
	lat?: number;
	lng?: number;
	/** Accuracy radius in metres. */
	acc?: number;
	updated_at?: string;
	on_my_way: string[];
}

/** An alert state (not a contact request). */
export interface SosAlertState extends SosState {
	id: string;
	status: SosStatus;
}

/** Payload of the `sos_update` event. Ids are empty for an SOS that was posted nowhere (it reaches the owner only). */
export interface SosUpdateEvent {
	channel_id: string;
	message_id: string;
	sos_state: SosState;
}

/** Payload of the `safety_contact` event. */
export interface SafetyContactEvent {
	owner_id: string;
	contact_id: string;
	status: 'waiting' | 'accepted' | 'declined' | 'removed' | 'stopped';
}

/** One person on a list: my emergency contacts (`user_id` is the contact) or my requests (`user_id` is who asked). */
export interface SafetyContact {
	user_id: string;
	username: string;
	domain: string;
	avatar_id?: string;
	status: 'waiting' | 'accepted';
	created_at: string;
}

export interface SafetySettings {
	emergency_number: string;
	share_phone: boolean;
}

/** Decrypted body of an `sos` message. */
export interface SosBody {
	v: 1;
	kind?: 'contact_request';
	note?: string;
	started_at: string;
	/** Only in an accepted contact's chat, and only when the sender chose to share the saved phone. */
	phone?: string;
}

export const MAX_CONTACTS = 5;
export const MAX_NOTE = 200;
export const MAX_NUMBER = 16;
/** How long the send button has to be held. */
export const HOLD_MS = 2000;
/** The countdown before an SOS goes out. */
export const COUNTDOWN_SECONDS = 5;
export const EXTEND_MS = 60 * 60_000;

/** Whether the state is an alert and not a contact request. */
export function isAlert(st: SosState | undefined): st is SosAlertState {
	return !!st && !st.kind && typeof st.id === 'string' && st.id !== '';
}

/** Reads a decrypted `sos` body; null for anything that is not one (the card then says it cannot be shown). */
export function parseSosBody(text: string | undefined): SosBody | null {
	if (!text) return null;
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return null;
	}
	if (typeof raw !== 'object' || raw === null) return null;
	const o = raw as Record<string, unknown>;
	if (typeof o.started_at !== 'string' || Number.isNaN(Date.parse(o.started_at))) return null;
	const body: SosBody = { v: 1, started_at: o.started_at };
	if (o.kind === 'contact_request') body.kind = 'contact_request';
	if (typeof o.note === 'string' && o.note.trim()) body.note = o.note.slice(0, MAX_NOTE);
	if (typeof o.phone === 'string' && o.phone.trim()) body.phone = o.phone.trim();
	return body;
}

/**
 * The status to show for an alert right now: the server computes it at read time, but a card kept open past the end
 * of the hour must not keep saying "active" before the next event arrives.
 */
export function effectiveStatus(st: SosAlertState, now: Date): SosStatus {
	if (st.status !== 'active') return st.status;
	if (st.expires_at && now.getTime() >= Date.parse(st.expires_at)) return 'ended';
	return 'active';
}

/**
 * Whole minutes left of an active SOS, to the nearest minute (never negative, and 1 while any time is left). Rounding
 * up would show a fresh one-hour SOS as "1 h 1 min left", because the server stamps its end a moment after its start.
 */
export function sosMinutesLeft(st: SosAlertState, now: Date): number {
	if (!st.expires_at) return 0;
	const ms = Date.parse(st.expires_at) - now.getTime();
	return ms <= 0 ? 0 : Math.max(1, Math.round(ms / 60_000));
}

/** A number written with the digits the app language uses: Persian digits for Persian, Latin everywhere else. */
export function localDigits(value: number, lang: string): string {
	const text = String(value);
	return lang.split('-')[0] === 'fa' ? text.replace(/\d/g, (d) => String.fromCharCode(0x06f0 + Number(d))) : text;
}

/**
 * Which "time left" line to show and its numbers: zero parts are dropped ("1 h left", "45 min left", "1 h 5 min left"),
 * and every number uses the language's own digits.
 */
export function timeLeftText(minutes: number, lang: string): { key: 'left_minutes' | 'left_hours' | 'left_hours_only'; values: { hours: string; minutes: string } } {
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	const values = { hours: localDigits(h, lang), minutes: localDigits(h > 0 ? m : minutes, lang) };
	return { key: h === 0 ? 'left_minutes' : m === 0 ? 'left_hours_only' : 'left_hours', values };
}

/** Total length of an SOS so far, in milliseconds, from its start to its expiry. */
export function sosTotalMs(st: SosAlertState): number {
	return st.expires_at ? Date.parse(st.expires_at) - Date.parse(st.started_at) : 0;
}

/** The server allows 8 hours in all; "Add 1 hour" is offered only while another hour still fits. */
export function canExtend(st: SosAlertState): boolean {
	return sosTotalMs(st) + EXTEND_MS <= 8 * 60 * 60_000 + 1000;
}

/** Fills in the card's progress of a press-and-hold: 0 to 1. */
export function holdProgress(startedAt: number, now: number, durationMs: number = HOLD_MS): number {
	return Math.max(0, Math.min(1, (now - startedAt) / durationMs));
}

/** Whole seconds left of a countdown that started at `startedAt` (5, 4, 3, 2, 1, then 0 when it is done). */
export function countdownLeft(startedAt: number, now: number, seconds: number = COUNTDOWN_SECONDS): number {
	return Math.max(0, Math.ceil(seconds - (now - startedAt) / 1000));
}

/** Applies an update to the state a message or the active bar already has; an older update never wins. */
export function mergeSosState(prev: SosState | undefined, next: SosState): SosState {
	if (!prev || prev.id !== next.id) return next;
	const a = prev.updated_at ? Date.parse(prev.updated_at) : 0;
	const b = next.updated_at ? Date.parse(next.updated_at) : 0;
	// Status changes carry no newer position, so only a stale position (older stamp) is kept out; statuses always apply.
	if (prev.status === next.status && b < a) return { ...next, lat: prev.lat, lng: prev.lng, acc: prev.acc, updated_at: prev.updated_at };
	return next;
}

/** Seconds since an update, for the card's "Updated 20 s ago". */
export function updatedAgoSeconds(st: SosState, now: Date): number | null {
	if (!st.updated_at) return null;
	return Math.max(0, Math.floor((now.getTime() - Date.parse(st.updated_at)) / 1000));
}

/** Whether a position is shown: an alert that was started without one has no map. */
export function hasPosition(st: SosState): st is SosState & { lat: number; lng: number } {
	return typeof st.lat === 'number' && typeof st.lng === 'number';
}

/** Phone number to dial: the one the sender shared, or nothing. Keeps digits, plus and a few separators. */
export function telTarget(phone: string | undefined): string | null {
	const p = (phone ?? '').trim();
	if (!/^\+?[0-9 ()\-.]{3,24}$/.test(p)) return null;
	return `tel:${p.replace(/[^0-9+]/g, '')}`;
}

const NOTE_KEY = 'cove.sos.note';

/** The note the person last wrote for their SOS; kept on this device only. */
export function readSavedNote(): string {
	try {
		return (localStorage.getItem(NOTE_KEY) ?? '').slice(0, MAX_NOTE);
	} catch {
		return '';
	}
}

export function saveNote(note: string): void {
	try {
		localStorage.setItem(NOTE_KEY, note.slice(0, MAX_NOTE));
	} catch {
		// Storage blocked: the note is simply not remembered.
	}
}

/** Emergency contacts who accepted, for "To mina and ali". */
export function acceptedNames(contacts: Pick<SafetyContact, 'username' | 'status'>[]): string[] {
	return contacts.filter((c) => c.status === 'accepted').map((c) => c.username);
}
