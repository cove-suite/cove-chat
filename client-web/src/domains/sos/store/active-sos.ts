import { create } from 'zustand';

import { getCurrentFix, type Fix } from '@/domains/location/utils/geolocate';
import { shouldSend, type ThrottleState } from '@/domains/location/utils/location';
import { apiExtendSos, apiGetActiveSos, apiSosCancel, apiSosPosition, apiSosSafe, apiStartSos } from '../api/sos.api';
import { effectiveStatus, mergeSosState, type SosAlertState, type SosState } from '../utils/sos-core';

/**
 * My own running SOS, in this tab. The state comes from the server (start, the `sos_update` events, and
 * `GET /api/safety/sos/active` on load and reconnect); while it is active the tab keeps sending positions through the
 * same throttle live location uses. The server drops anything closer than 5 s to the last one, and the throttle never
 * sends faster than every 10 s, so the two never fight.
 */
interface ActiveSosState {
	sos: SosAlertState | null;
	/** True once the browser refused or lost the position: the SOS goes on without a map. */
	noLocation: boolean;
}

export const useActiveSos = create<ActiveSosState>(() => ({ sos: null, noLocation: false }));

let watchId: number | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;
let expiry: ReturnType<typeof setTimeout> | null = null;
let lastReading: Fix | null = null;
let throttle: ThrottleState | undefined;
let sending = false;

function isAlertState(st: SosState | null | undefined): st is SosAlertState {
	return !!st && !st.kind && !!st.id;
}

/** Keeps the state, starting or stopping the position watch and the expiry check to match it. */
export function setActiveSos(next: SosState | null | undefined): void {
	const prev = useActiveSos.getState().sos;
	if (!isAlertState(next) || effectiveStatus(next, new Date()) !== 'active') {
		// An ended state for a different SOS than the one running is none of this tab's business.
		if (isAlertState(next) && prev && prev.id !== next.id) return;
		stopTracking();
		useActiveSos.setState({ sos: null, noLocation: false });
		return;
	}
	const merged = mergeSosState(prev ?? undefined, next) as SosAlertState;
	useActiveSos.setState({ sos: merged });
	if (!prev || prev.id !== merged.id) startTracking();
	armExpiry(merged);
}

/** Re-reads the running SOS from the server (page load, reconnect). */
export async function refreshActiveSos(): Promise<void> {
	try {
		setActiveSos(await apiGetActiveSos());
	} catch {
		// Offline or SOS turned off: keep what we have; the next reconnect asks again.
	}
}

function armExpiry(st: SosAlertState): void {
	if (expiry) clearTimeout(expiry);
	expiry = null;
	if (!st.expires_at) return;
	// A moment after the end, ask the server what became of it (it may have been extended from another device).
	const wait = Math.max(0, Date.parse(st.expires_at) - Date.now()) + 1500;
	expiry = setTimeout(() => void refreshActiveSos().then(() => {
		const cur = useActiveSos.getState().sos;
		if (cur && effectiveStatus(cur, new Date()) !== 'active') setActiveSos({ ...cur, status: 'ended' });
	}), wait);
}

function startTracking(): void {
	throttle = undefined;
	if (watchId !== null || typeof navigator === 'undefined' || !navigator.geolocation) {
		if (typeof navigator === 'undefined' || !navigator.geolocation) useActiveSos.setState({ noLocation: true });
		return;
	}
	watchId = navigator.geolocation.watchPosition(
		(pos) => {
			lastReading = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy };
			if (useActiveSos.getState().noLocation) useActiveSos.setState({ noLocation: false });
			void tick();
		},
		(err) => {
			if (err.code === 1) useActiveSos.setState({ noLocation: true });
		},
		{ enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 },
	);
	heartbeat = setInterval(() => void tick(), 5_000);
}

function stopTracking(): void {
	if (watchId !== null && typeof navigator !== 'undefined') navigator.geolocation?.clearWatch(watchId);
	watchId = null;
	if (heartbeat) clearInterval(heartbeat);
	heartbeat = null;
	if (expiry) clearTimeout(expiry);
	expiry = null;
	lastReading = null;
	throttle = undefined;
}

/** Sends the latest reading when the throttle allows it. */
async function tick(): Promise<void> {
	const sos = useActiveSos.getState().sos;
	if (!sos || !lastReading || sending) return;
	const now = Date.now();
	if (!shouldSend(throttle, lastReading, now)) return;
	sending = true;
	try {
		throttle = { lastAt: now, lastLat: lastReading.lat, lastLng: lastReading.lng };
		const r = await apiSosPosition(sos.id, lastReading.lat, lastReading.lng, lastReading.acc);
		if (r.sos_state) setActiveSos(r.sos_state);
	} catch {
		// A failed send is retried by the next heartbeat; a 409 means it ended, and its update will arrive.
		throttle = undefined;
	} finally {
		sending = false;
	}
}

/** What the send flow reports back. */
export interface LaunchResult {
	sos: SosAlertState;
	/** False when no position could be had: the SOS went out without a map. */
	located: boolean;
}

/**
 * Sends the SOS: starts it on the server (a second start returns the running one) and gives it the first position at
 * once. `fix` is the position the caller already asked the browser for, or null when it was refused or did not come.
 */
export async function launchSos(note: string, fix: Fix | null): Promise<LaunchResult> {
	const r = await apiStartSos(note.trim() || undefined);
	const sos = r.sos_state as SosAlertState;
	lastReading = fix;
	useActiveSos.setState({ noLocation: !fix });
	setActiveSos(sos);
	if (fix) void tick();
	return { sos, located: !!fix };
}

/** Asks for one position without ever rejecting: null when refused, unavailable or too slow. */
export async function readFixOrNull(timeoutMs = 8_000): Promise<Fix | null> {
	try {
		return await getCurrentFix(timeoutMs);
	} catch {
		return null;
	}
}

export async function markSafe(): Promise<void> {
	const sos = useActiveSos.getState().sos;
	if (!sos) return;
	const st = await apiSosSafe(sos.id);
	setActiveSos(st);
}

export async function markMistake(): Promise<void> {
	const sos = useActiveSos.getState().sos;
	if (!sos) return;
	const st = await apiSosCancel(sos.id);
	setActiveSos(st);
}

export async function addHour(): Promise<void> {
	const sos = useActiveSos.getState().sos;
	if (!sos) return;
	setActiveSos(await apiExtendSos(sos.id));
}

/** Test and sign-out helper: forgets everything without telling the server. */
export function resetActiveSos(): void {
	stopTracking();
	useActiveSos.setState({ sos: null, noLocation: false });
}
