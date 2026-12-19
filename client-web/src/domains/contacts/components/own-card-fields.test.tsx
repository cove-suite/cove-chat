import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async (importOriginal) => ({
	...(await importOriginal<typeof import('react-i18next')>()),
	useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('@/components/Avatar', () => ({ Avatar: () => <span data-testid="avatar" /> }));

import { NO_FIELDS } from '../utils/contact';
import { OwnCardFields } from './own-card-fields';

const user = { id: 'u1', username: 'deniz', domain: 'cove.example.org' };

describe('OwnCardFields', () => {
	it('lists a box for each saved field, both off, and never one for a field that is not saved', () => {
		const { rerender } = render(<OwnCardFields user={user} details={{ phone: '+90 532', email: 'd@example.org' }} choice={NO_FIELDS} onChoice={() => undefined} />);
		const phone = screen.getByRole('checkbox', { name: 'contacts.phone' });
		const email = screen.getByRole('checkbox', { name: 'contacts.email' });
		expect(phone.getAttribute('aria-checked')).toBe('false');
		expect(email.getAttribute('aria-checked')).toBe('false');

		rerender(<OwnCardFields user={user} details={{ phone: '', email: 'd@example.org' }} choice={NO_FIELDS} onChoice={() => undefined} />);
		expect(screen.queryByRole('checkbox', { name: 'contacts.phone' })).toBeNull();
		expect(screen.getByRole('checkbox', { name: 'contacts.email' })).toBeTruthy();

		rerender(<OwnCardFields user={user} details={{ phone: '', email: '' }} choice={NO_FIELDS} onChoice={() => undefined} />);
		expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
	});

	it('ticking a box reports the new choice and leaves the other alone', () => {
		const onChoice = vi.fn();
		render(<OwnCardFields user={user} details={{ phone: '+90 532', email: 'd@example.org' }} choice={{ phone: false, email: true }} onChoice={onChoice} />);
		fireEvent.click(screen.getByRole('checkbox', { name: 'contacts.phone' }));
		expect(onChoice).toHaveBeenCalledWith({ phone: true, email: true });
	});

	it('links to Settings only while a field is missing', () => {
		const open = vi.fn();
		const { rerender } = render(<OwnCardFields user={user} details={{ phone: '+90 532', email: '' }} choice={NO_FIELDS} onChoice={() => undefined} onOpenSettings={open} />);
		fireEvent.click(screen.getByRole('button', { name: 'contacts.add_details' }));
		expect(open).toHaveBeenCalledTimes(1);
		rerender(<OwnCardFields user={user} details={{ phone: '+90 532', email: 'd@example.org' }} choice={NO_FIELDS} onChoice={() => undefined} onOpenSettings={open} />);
		expect(screen.queryByRole('button', { name: 'contacts.add_details' })).toBeNull();
	});
});
