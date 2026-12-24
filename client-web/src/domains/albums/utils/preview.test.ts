import { beforeAll, describe, expect, it, vi } from 'vitest';

import type { Message } from '@/types/api';

vi.mock('@/lib/db', () => ({ db: { getCachedMessages: async () => [], messages: { get: async () => undefined } } }));

import '../strings/register';
import { albumPreview } from './preview';

const msg = (pos: number, size: number) => ({ id: `m${pos}`, channel_id: 'c1', sender_id: 'u2', type: 'file', group_id: 'preview-1', group_pos: pos, group_size: size }) as Message;
const body = (mime: string, caption?: string) => JSON.stringify({ file_id: 'f', name: 'x', mime, size: 1, nonce: 'n', caption });

describe('albumPreview', () => {
	beforeAll(async () => {
		await import('@/i18n');
	});

	it('counts a group and keeps its caption as parts arrive', async () => {
		expect(await albumPreview(body('image/png', 'Trip'), msg(0, 3))).toBe('3 photos, Trip');
		expect(await albumPreview(body('video/mp4'), msg(1, 3))).toBe('3 photos and videos, Trip');
	});

	it('uses the caption of a single file, and nothing otherwise', async () => {
		expect(await albumPreview(body('image/png', 'Hi'))).toBe('Hi');
		expect(await albumPreview(body('image/png'))).toBeNull();
	});
});
