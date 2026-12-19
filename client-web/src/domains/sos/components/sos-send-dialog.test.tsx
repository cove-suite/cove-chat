import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async (importOriginal) => ({
	...(await importOriginal<typeof import('react-i18next')>()),
	useTranslation: () => ({ t: (k: string) => (k === 'sos.send.note_placeholder' ? 'I need help. This is my live location.' : k) }),
}));
vi.mock('../strings/register', () => ({}));
vi.mock('@/domains/location/strings/register', () => ({}));
vi.mock('../hooks/use-safety', () => ({
	useSafetyContacts: () => ({ data: [] }),
	useSafetySettings: () => ({ data: undefined }),
}));
vi.mock('./hold-button', () => ({ HoldButton: () => <button type="button">hold</button> }));
vi.mock('@/components/modal-shell', () => ({ ModalShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

import { SosSendDialog } from './sos-send-dialog';

beforeEach(() => localStorage.clear());

describe('SosSendDialog note', () => {
	it('starts with the default note as real text, and the counter shows its length', () => {
		render(<SosSendDialog open onOpenChange={() => undefined} />);
		const note = screen.getByLabelText('sos.send.note_label') as HTMLTextAreaElement;
		expect(note.value).toBe('I need help. This is my live location.');
		expect(note.placeholder).toBe('');
		expect(screen.getByText(/^38\/200$/)).toBeTruthy();
	});

	it('uses the saved note when there is one', () => {
		localStorage.setItem('cove.sos.note', 'Call my brother');
		render(<SosSendDialog open onOpenChange={() => undefined} />);
		expect((screen.getByLabelText('sos.send.note_label') as HTMLTextAreaElement).value).toBe('Call my brother');
	});
});
