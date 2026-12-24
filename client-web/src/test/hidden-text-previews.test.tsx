import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import '@/i18n';
import { ChatSearchPanel } from '@/components/Chat/ChatSearchPanel';
import { linkTitle } from '@/components/Chat/files/channel-files';
import { botMessagePreview } from '@/domains/bots/utils/bot-message';
import { partsLabel } from '@/domains/albums/utils/label';
import { albumPreview } from '@/domains/albums/utils/preview';
import { findInvite } from '@/domains/channels/utils/invite-link-text';
import { draftPreview } from '@/domains/drafts/utils/drafts';
import { ReplyPreview } from '@/domains/messages/components/composer-banners';
import { pinSnippet } from '@/domains/pins/utils/pins';
import { buildEvidence } from '@/domains/reports/utils/reports';
import { indexMessage } from '@/lib/history-index';
import { firstLink, previewMatchesText } from '@/lib/link-preview';
import { buildMessagePreview } from '@/utils/messagePreview';
import { plainPreview } from '@/utils/plain-preview';

vi.mock('@/ws', async (original) => ({
	...(await original<typeof import('@/ws')>()),
	decryptText: vi.fn(async (_channel: string, text: string) => text),
}));

const SECRET = 'the gardener';
const text = `Yes! ||${SECRET} did it||`;
const message = { id: 'm1', sender_id: 'u1', sent_at: '2026-01-01T10:00:00Z', type: 'text' as const };
const channel = { id: 'c1', name: 'g', members: ['u1', 'u2'], member_names: { u1: 'Sara' } } as never;

describe('hidden text outside the message itself', () => {
	it('reads as "Hidden text" in the chat list, for people and bots', async () => {
		await expect(buildMessagePreview(channel, 'u1', 'text', text, '', 'u2')).resolves.toBe('Sara: Yes! Hidden text');
		const bot = JSON.stringify({ v: 1, text });
		await expect(buildMessagePreview(channel, 'u1', 'bot', bot, '', 'u2')).resolves.toBe('Sara: Yes! Hidden text');
		expect(botMessagePreview(bot)).toBe('Yes! Hidden text');
	});

	it('also in drafts, pins, reminders (same line as pins), link rows and reply quotes', () => {
		expect(plainPreview(text)).toBe('Yes! Hidden text');
		expect(draftPreview(text)).toBe('Yes! Hidden text');
		expect(pinSnippet({ type: 'text', text })).toBe('Yes! Hidden text');
		expect(linkTitle({ url: 'https://a.example', domain: 'a.example', message: { text: `${text} https://a.example` } as never })).not.toContain(SECRET);
		render(
			<QueryClientProvider client={new QueryClient()}>
				<ReplyPreview message={{ ...message, channel_id: 'c1', text } as never} senderName="Sara" />
			</QueryClientProvider>,
		);
		expect(document.body.textContent).toContain('Yes! Hidden text');
		expect(document.body.textContent).not.toContain(SECRET);
	});

	it('also in the caption of a file, wherever the caption is shown', async () => {
		const body = JSON.stringify({ file_id: 'f1', name: 'a.png', mime: 'image/png', caption: text });
		const part = { ...message, ciphertext: '', nonce: '', compression: 'none', type: 'file' as const, channel_id: 'c1', group_id: 'group-123', group_pos: 0, group_size: 2, text: body };
		// Reply quote, reply bar, pinned message and reminder all draw this line.
		for (const line of [partsLabel([{ text: body }]), partsLabel([part, part]), partsLabel([part])]) {
			expect(line).toContain('Yes! Hidden text');
			expect(line).not.toContain(SECRET);
		}
		// Chat list and notification.
		await expect(albumPreview(body, part)).resolves.not.toContain(SECRET);
		await expect(albumPreview(body)).resolves.not.toContain(SECRET);
		const found = indexMessage({ ...message, type: 'file' }, body)!;
		render(<ChatSearchPanel channel={channel} results={[found]} query="gardener" active scanning={false} complete failed={false} onScanMore={() => {}} onJump={() => {}} />);
		expect(document.body.textContent).not.toContain(SECRET);
		// A report shares no file message, so no caption goes with it.
		expect(buildEvidence([part as never], part.id)).toBeUndefined();
	});

	it('is left out of search results', () => {
		const results = [{ ...message, text, links: [], kinds: [] }];
		render(<ChatSearchPanel channel={channel} results={results} query="gardener" active scanning={false} complete failed={false} onScanMore={() => {}} onJump={() => {}} />);
		expect(screen.getByText(/Hidden text/)).toBeInTheDocument();
		expect(document.body.textContent).not.toContain(SECRET);
	});

	it('gives its links no preview, no invite card and no place in the links list', () => {
		const hidden = '||https://secret.example/join/abc-1|| then https://open.example';
		expect(firstLink(hidden)).toBe('https://open.example');
		expect(firstLink('||[x](https://secret.example)||')).toBeNull();
		expect(previewMatchesText({ url: 'https://secret.example' }, '||https://secret.example||')).toBe(false);
		expect(findInvite(hidden)).toBeNull();
		expect(indexMessage(message, hidden)?.links).toEqual(['https://open.example']);
	});
});
