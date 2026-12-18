import '../strings/register';
import { toast } from 'sonner';
import { create } from 'zustand';

import i18n from '@/i18n';
import { wsSend } from '@/ws';
import { geoErrorKey, shouldSend, type ThrottleState } from '../utils/location';
import { registerLiveStop } from './live-stop';

const wsLocationUpdate = (channelId: string, messageId: string, lat: number, lng: number, acc?: number) =>
	wsSend({ type: 'location_update', payload: { channel_id: channelId, message_id: messageId, lat, lng, ...(acc ? { acc: Math.round(acc) } : {}) } });
const wsLocationStop = (channelId: string, messageId: string) => wsSend({ type: 'location_stop', payload: { channel_id: channelId, message_id: messageId } });

/** A live location this tab is sending. */
export interface LiveShare {
	channelId: string;
	messageId: string;
	/** Epoch milliseconds when the share ends. */
	until: number;
}

interface LiveSharesState {
	/** Active shares by message id. */
	shares: Record<string, LiveShare>;
}

export const useLiveShares = create<LiveSharesState>(() => ({ shares: {} }));

/** Shares announced by a send but not yet matched to the server's message id. */
const pending = new Map<string, { until: number; at: number }>();
const throttle = new Map<string, ThrottleState>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let watchId: number | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;
let lastReading: { lat: number; lng: number; acc?: number } | null = null;
/** Called when the browser stops giving positions (permission taken away). */
let onFailure: ((key: string) => void) | null = (key) =>
	toast.error(i18n.t('location.live_stopped_denied', { reason: i18n.t(key) }));

/** Registers a handler for a watch failure that ends all shares; the UI turns it into a toast. */
export function setLiveFailureHandler(fn: ((key: string) => void) | null): void {
	onFailure = fn;
}

/** Remembers that the next own location message in `channelId` is a live share ending at `until`. */
export function expectLiveShare(channelId: string, until: number): void {
	pending.set(channelId, { until, at: Date.now() });
}

/** Forgets an expectation (the send failed). */
export function cancelExpectedShare(channelId: string): void {
	pending.delete(channelId);
}

/** Called for every own message echoed by the server: a location that was announced starts sending positions. */
export function bindPendingShare(channelId: string, messageId: string): void {
	const p = pending.get(channelId);
	if (!p) return;
	pending.delete(channelId);
	if (Date.now() - p.at > 30_000) return;
	startShare({ channelId, messageId, until: p.until });
}

function startShare(share: LiveShare): void {
	useLiveShares.setState((s) => ({ shares: { ...s.shares, [share.messageId]: share } }));
	timers.set(
		share.messageId,
		setTimeout(() => stopShare(share.messageId, false), Math.max(0, share.until - Date.now())),
	);
	ensureWatch();
	// The first position is already in the message; send an update at once only if we have a newer reading.
	if (lastReading) sendTo(share, lastReading, Date.now());
}

function ensureWatch(): void {
	if (watchId !== null || typeof navigator === 'undefined' || !navigator.geolocation) return;
	watchId = navigator.geolocation.watchPosition(
		(pos) => {
			lastReading = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy };
			tick();
		},
		(err) => {
			// Denied while sharing: nothing more can be sent, so end the shares rather than pretend.
			if (err.code === 1) {
				stopAll();
				onFailure?.(geoErrorKey(err));
			}
		},
		{ enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 },
	);
	heartbeat = setInterval(tick, 5_000);
}

function sendTo(share: LiveShare, r: { lat: number; lng: number; acc?: number }, now: number): void {
	if (now >= share.until) return;
	if (!shouldSend(throttle.get(share.messageId), r, now)) return;
	if (wsLocationUpdate(share.channelId, share.messageId, r.lat, r.lng, r.acc)) {
		throttle.set(share.messageId, { lastAt: now, lastLat: r.lat, lastLng: r.lng });
	}
}

function tick(): void {
	if (!lastReading) return;
	const now = Date.now();
	for (const share of Object.values(useLiveShares.getState().shares)) sendTo(share, lastReading, now);
}

function releaseWatch(): void {
	if (Object.keys(useLiveShares.getState().shares).length > 0) return;
	if (watchId !== null) navigator.geolocation.clearWatch(watchId);
	watchId = null;
	if (heartbeat) clearInterval(heartbeat);
	heartbeat = null;
	lastReading = null;
}

/**
 * Ends one share. `notify` tells the server (the person pressed Stop); an expiry needs no message, the server ends the
 * share on its own at the same moment.
 */
export function stopShare(messageId: string, notify: boolean): void {
	const share = useLiveShares.getState().shares[messageId];
	if (notify) {
		// Also works for a share started in another tab or before a reload: the server accepts a stop from the sender.
		const channelId = share?.channelId ?? stopTargets.get(messageId);
		if (channelId) wsLocationStop(channelId, messageId);
	}
	clearTimeout(timers.get(messageId));
	timers.delete(messageId);
	throttle.delete(messageId);
	useLiveShares.setState((s) => {
		const next = { ...s.shares };
		delete next[messageId];
		return { shares: next };
	});
	releaseWatch();
}

/** Channel to send `location_stop` to for a share this tab is not running (the bubble registers it). */
const stopTargets = new Map<string, string>();

/** Lets a bubble end a share that was started elsewhere (another tab, or before a reload). */
export function stopRemoteShare(channelId: string, messageId: string): void {
	stopTargets.set(messageId, channelId);
	stopShare(messageId, true);
	stopTargets.delete(messageId);
}

/** Ends every share (logout, permission taken away). Tells the server so other people see it ended. */
export function stopAll(): void {
	for (const id of Object.keys(useLiveShares.getState().shares)) stopShare(id, true);
}

registerLiveStop(stopAll);
