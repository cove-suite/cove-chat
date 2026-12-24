// tab-notify.ts
import { useAuthStore, useChannelStore } from '@/store/store';
import { useWhisperStore } from '@/store/whisperStore';
import type { Channel } from '@/types/api';
import { isMuted } from '@/domains/channels/utils/chat-prefs';
import { isDirectMessage } from './channel';
import { isWails } from './wails';

/**
 * Tab-icon unread badge (Slack/Discord style): while any chat the user is in has unseen messages — or another user
 * is requesting to start a Whisper session — the browser tab shows the app icon with a red dot; once every chat has
 * been read and no invite is pending, the plain icon returns. No counts, no title changes — just the dot on/off.
 * An installed web app's icon and the desktop app's taskbar, dock and tray icons also carry the number.
 */

const ICON_HREF = '/favicon.svg';
const SIZE = 64;

/**
 * Whether the tab should show the unread dot: any non-archived, unmuted chat with unseen messages. Archived chats
 * are handled by the sidebar's Archived badge, and muted chats don't raise any notification at all.
 */
export function hasUnseenMessages(
	channels: Pick<Channel, 'archived' | 'unread_count' | 'muted_until'>[],
	now: number = Date.now(),
): boolean {
	return channels.some((c) => !c.archived && !isMuted(c, now) && (c.unread_count ?? 0) > 0);
}

/** Messages waiting in chats that may notify. */
function unreadTotal(channels: Pick<Channel, 'archived' | 'unread_count' | 'muted_until'>[]): number {
	return channels.reduce((sum, c) => sum + (c.archived || isMuted(c) ? 0 : (c.unread_count ?? 0)), 0);
}

/** The number on an installed app's icon. Browsers without it do nothing. */
function showCount(channels: Pick<Channel, 'archived' | 'unread_count' | 'muted_until'>[]): void {
	const n = unreadTotal(channels);
	if (n === shownCount || !('setAppBadge' in navigator)) return;
	shownCount = n;
	navigator.setAppBadge(n).catch(() => {}); // 0 clears it; a page that is not installed may be refused
}
let shownCount = -1;

/** Whether unseen Whisper messages should show the dot (skipped when the peer's DM chat is archived or muted). */
export function hasUnseenWhisperMessages(
	unreadCount: number,
	peerId: string | null | undefined,
	channels: (Pick<Channel, 'archived' | 'muted_until' | 'members' | 'kind' | 'name'>)[],
	now: number = Date.now(),
): boolean {
	if (unreadCount <= 0) return false;
	if (!peerId) return true;
	const dm = channels.find((c) => isDirectMessage(c as Channel) && c.members.includes(peerId));
	if (!dm) return true;
	return !dm.archived && !isMuted(dm, now);
}

/** Whether a pending Whisper session invite should raise the dot — an incoming request to start a Whisper gets
 * the same icon notification as unseen messages, regardless of the peer's DM mute/archive state. */
export function hasPendingWhisperInvite(incomingInvite: unknown): boolean {
	return incomingInvite != null;
}

// [unread messages, something waits] for screen readers, by the page's language.
const BADGE_WORDS: Record<string, [string, string]> = {
	en: ['Unread messages', 'New activity'],
	fa: ['پیام‌های خوانده‌نشده', 'فعالیت تازه'],
	ar: ['الرسائل غير المقروءة', 'نشاط جديد'],
	ru: ['Непрочитанные сообщения', 'Новые события'],
	tr: ['Okunmamış mesajlar', 'Yeni etkinlik'],
};

function badgeText(count: number, dot: boolean): string {
	const [unread, activity] = BADGE_WORDS[document.documentElement.lang.split('-')[0]] ?? BADGE_WORDS.en;
	return count > 0 ? `${unread}: ${count > 99 ? '99+' : count}` : dot ? activity : '';
}

/**
 * Desktop app: mirrors the unread state onto the taskbar, dock and tray icons. A number for unread messages, a dot
 * when only a Whisper message or invite waits, nothing when signed out. Older desktop builds have no SetUnread.
 */
function initDesktopBadge(): () => void {
	const app = (window as unknown as { go?: { main?: { App?: { SetUnread?: (count: number, dot: boolean, label: string) => Promise<void> } } } })
		.go?.main?.App;
	if (!app?.SetUnread) return () => {};
	let sent = '';
	const sync = () => {
		const signedIn = useAuthStore.getState().user != null;
		const channels = signedIn ? useChannelStore.getState().channels : [];
		const whisper = useWhisperStore.getState();
		const count = unreadTotal(channels);
		const dot =
			signedIn &&
			count === 0 &&
			(hasPendingWhisperInvite(whisper.incomingInvite) ||
				hasUnseenWhisperMessages(whisper.unreadCount, whisper.activeSession?.peerId, channels));
		const text = badgeText(count, dot);
		const next = `${count} ${dot} ${text}`;
		if (next === sent) return;
		sent = next;
		app.SetUnread?.(count, dot, text).catch(() => {
			sent = ''; // try again with the next change
		});
	};
	const stops = [useAuthStore.subscribe(sync), useChannelStore.subscribe(sync), useWhisperStore.subscribe(sync)];
	sync();
	return () => stops.forEach((stop) => stop());
}

/** Finds the page's favicon <link>, creating it if the markup ever changes. */
function iconLink(): HTMLLinkElement | null {
	if (typeof document === 'undefined') return null;
	let link = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
	if (!link) {
		link = document.createElement('link');
		link.rel = 'icon';
		link.type = 'image/svg+xml';
		document.head.appendChild(link);
	}
	return link;
}

// The site SVG carries a viewBox but no width/height; an <img> drawn from a data URL needs explicit dimensions, so
// they are injected once and the SVG travels as a URI (no extra request, no canvas tainting).
let baseSvg: Promise<string | null> | undefined;
function baseSvgDataUri(): Promise<string | null> {
	if (!baseSvg) {
		baseSvg = fetch(ICON_HREF)
			.then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
			.then((svg) => {
				const sized = /<svg[^>]*\swidth=/.test(svg) ? svg : svg.replace(/<svg/, `<svg width="${SIZE}" height="${SIZE}"`);
				return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
			})
			.catch(() => {
				// Do not cache the failure: the next unread change retries (e.g. the network was down at startup).
				baseSvg = undefined;
				return null;
			});
	}
	return baseSvg;
}

function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error('icon image failed to load'));
		img.src = src;
	});
}

// The badged icon (base artwork plus a red dot bottom-right, Discord's red on a white ring) is drawn once and kept.
let badge: Promise<string | null> | undefined;
async function drawBadge(): Promise<string | null> {
	try {
		const uri = await baseSvgDataUri();
		if (!uri) return null;
		const img = await loadImage(uri);
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = SIZE;
		const ctx = canvas.getContext('2d');
		if (!ctx) return null;
		ctx.drawImage(img, 0, 0, SIZE, SIZE);
		// The white ring keeps the dot legible on both light and dark browser chrome.
		ctx.beginPath();
		ctx.arc(SIZE - 14, SIZE - 14, 12, 0, Math.PI * 2);
		ctx.lineWidth = 5;
		ctx.strokeStyle = '#FFFFFF';
		ctx.stroke();
		ctx.fillStyle = '#ED4245';
		ctx.fill();
		return canvas.toDataURL('image/png');
	} catch {
		return null;
	}
}
function badgeDataUri(): Promise<string | null> {
	if (!badge) {
		badge = drawBadge().then((uri) => {
			// Retry on the next unread change rather than leaving the badge disabled for the whole session.
			if (!uri) badge = undefined;
			return uri;
		});
	}
	return badge;
}

/**
 * Starts mirroring unread state onto the tab icon (in the desktop app: onto the app's icons). Safe to call once; repeated calls are no-ops. The icon is only
 * touched when the desired state actually changes, so browsers never re-render a tab for nothing.
 */
export function initTabNotifications(): () => void {
	if (isWails()) return initDesktopBadge();
	if (typeof document === 'undefined') return () => {};
	const link = iconLink();
	if (!link) return () => {};
	const plain = link.getAttribute('href') || ICON_HREF;

	let applied: 'plain' | 'badge' = 'plain';
	let running = false;
	let queued = false;

	const sync = async () => {
		if (running) {
			queued = true; // Re-run after the current pass so a change mid-render is not missed.
			return;
		}
		running = true;
		try {
			do {
				queued = false;
				const channels = useChannelStore.getState().channels;
				const whisper = useWhisperStore.getState();
				showCount(channels);
				const want: 'plain' | 'badge' =
					hasUnseenMessages(channels) ||
					hasPendingWhisperInvite(whisper.incomingInvite) ||
					hasUnseenWhisperMessages(whisper.unreadCount, whisper.activeSession?.peerId, channels)
						? 'badge'
						: 'plain';
				if (want === applied) break;
				const href = want === 'badge' ? await badgeDataUri() : plain;
				if (!href) {
					// Could not render (no network for the icon, etc.): leave the plain icon in place for good.
					applied = 'plain';
					break;
				}
				link.setAttribute('href', href);
				applied = want;
			} while (queued);
		} finally {
			running = false;
		}
	};

	// The channel store's list changes on every unread increment, read, mute or refresh; sync is a cheap read.
	const unsubscribeChannels = useChannelStore.subscribe(sync);
	const unsubscribeWhisper = useWhisperStore.subscribe(sync);
	void sync();
	return () => {
		unsubscribeChannels();
		unsubscribeWhisper();
	};
}