import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import '@/i18n';
import { Dialog, DialogContent, DialogTitle } from '@cove-suite/ui';

import FormatToolbar from './format-toolbar';

function Box({ onChange }: { onChange: (v: string) => void }) {
	const ref = useRef<HTMLTextAreaElement>(null);
	const [value, setValue] = useState('a word');
	return (
		<>
			<textarea aria-label="box" ref={ref} value={value} onChange={(e) => setValue(e.target.value)} />
			<FormatToolbar
				inputRef={ref}
				value={value}
				onChange={(v) => {
					setValue(v);
					onChange(v);
				}}
			/>
		</>
	);
}

async function selectWord() {
	const onChange = vi.fn();
	render(<Box onChange={onChange} />);
	const box = screen.getByLabelText<HTMLTextAreaElement>('box');
	await act(async () => {
		box.focus();
		box.setSelectionRange(2, 6);
		fireEvent.keyUp(box);
	});
	return { box, onChange };
}
const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));

describe('FormatToolbar', () => {
	it('shows for a selection, turns a button on and off again', async () => {
		const { box } = await selectWord();
		const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));
		expect(names).toEqual(['Bold', 'Italic', 'Underline', 'Strikethrough', 'Hidden', 'Code', 'Link', 'Quote']);
		fireEvent.click(screen.getByRole('button', { name: 'Hidden' }));
		await frame();
		expect(box.value).toBe('a ||word||');
		expect(screen.getByRole('button', { name: 'Hidden' })).toHaveAttribute('aria-pressed', 'true');
		fireEvent.click(screen.getByRole('button', { name: 'Hidden' }));
		await frame();
		expect(box.value).toBe('a word');
		await act(async () => {
			box.setSelectionRange(0, 0);
			fireEvent.keyUp(box);
		});
		expect(screen.queryByRole('toolbar')).toBeNull();
	});

	it.each([
		['KeyB', false, 'a **word**'],
		['KeyI', false, 'a _word_'],
		['KeyU', false, 'a ++word++'],
		['KeyX', true, 'a ~~word~~'],
		['KeyP', true, 'a ||word||'],
		['KeyE', false, 'a `word`'],
	])('Ctrl with %s (Shift %s)', async (code, shiftKey, expected) => {
		const { box } = await selectWord();
		const event = fireEvent.keyDown(box, { code, ctrlKey: true, shiftKey });
		expect(event).toBe(false);
		await frame();
		expect(box.value).toBe(expected);
	});

	it('Ctrl+K opens the address field and writes only safe links', async () => {
		const { box } = await selectWord();
		fireEvent.keyDown(box, { code: 'KeyK', metaKey: true });
		const field = screen.getByLabelText('Link address');
		fireEvent.change(field, { target: { value: 'javascript:alert(1)' } });
		fireEvent.keyDown(field, { key: 'Enter' });
		expect(field).toHaveAttribute('aria-invalid', 'true');
		expect(box.value).toBe('a word');
		fireEvent.change(field, { target: { value: 'example.com' } });
		fireEvent.keyDown(field, { key: 'Enter' });
		await frame();
		expect(box.value).toBe('a [word](https://example.com)');
		for (const [typed, written] of [['mailto:a@b.co', 'a [word](mailto:a@b.co)'], ['file:///x', 'a word']]) {
			await act(async () => {
				fireEvent.change(box, { target: { value: 'a word' } });
				box.setSelectionRange(2, 6);
				fireEvent.keyUp(box);
			});
			fireEvent.keyDown(box, { code: 'KeyK', ctrlKey: true });
			fireEvent.change(screen.getByLabelText('Link address'), { target: { value: typed } });
			fireEvent.keyDown(screen.getByLabelText('Link address'), { key: 'Enter' });
			await frame();
			expect(box.value).toBe(written);
			if (screen.queryByLabelText('Link address')) fireEvent.keyDown(screen.getByLabelText('Link address'), { key: 'Escape' });
			await frame();
		}
	});
});

describe('FormatToolbar in a dialog', () => {
	it('is part of the dialog, so its link field keeps the focus and Tab reaches it', async () => {
		render(
			<Dialog open>
				<DialogContent aria-describedby={undefined}>
					<DialogTitle>Send</DialogTitle>
					<Box onChange={() => {}} />
				</DialogContent>
			</Dialog>,
		);
		const box = screen.getByLabelText<HTMLTextAreaElement>('box');
		await act(async () => {
			box.focus();
			box.setSelectionRange(2, 6);
			fireEvent.keyUp(box);
		});
		expect(screen.getByRole('dialog')).toContainElement(screen.getByRole('toolbar'));
		await act(async () => void fireEvent.keyDown(box, { key: 'Tab' }));
		expect(screen.getByRole('button', { name: 'Bold' })).toHaveFocus();
		await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Link' })));
		expect(screen.getByRole('textbox', { name: 'Link address' })).toHaveFocus();
	});
});
