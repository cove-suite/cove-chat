import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { toDigits } from '../utils/digits';
import { CodeInput } from './code-input';

function Field({ onComplete }: { onComplete: (v: string) => void }) {
	const [value, setValue] = useState('');
	return <CodeInput label="code" value={value} onChange={setValue} onComplete={onComplete} />;
}

const setup = () => {
	const done = vi.fn();
	render(<Field onComplete={done} />);
	return { done, input: screen.getByLabelText('code') as HTMLInputElement };
};
const boxes = () => screen.getAllByTestId('code-box').map((b) => b.textContent).join('');
const type = (input: HTMLInputElement, value: string) => fireEvent.change(input, { target: { value } });
const paste = (input: HTMLInputElement, text: string) => fireEvent.paste(input, { clipboardData: { getData: () => text } });

describe('CodeInput', () => {
	it('is one numeric one-time-code field with focus, shown as six boxes left to right', () => {
		document.documentElement.dir = 'rtl';
		const { input } = setup();
		expect(screen.getAllByRole('textbox')).toHaveLength(1);
		expect(input).toHaveAttribute('inputmode', 'numeric');
		expect(input).toHaveAttribute('autocomplete', 'one-time-code');
		expect(input).toHaveFocus();
		expect(screen.getAllByTestId('code-box')).toHaveLength(6);
		expect(input.parentElement).toHaveAttribute('dir', 'ltr');
		document.documentElement.dir = 'ltr';
	});

	it('fills the boxes while typing and finishes once on the sixth digit', () => {
		const { input, done } = setup();
		for (const v of ['4', '48', '482', '4829', '48291']) type(input, v);
		expect(boxes()).toBe('48291');
		expect(done).not.toHaveBeenCalled();
		type(input, '482913');
		type(input, '4829130');
		expect(done).toHaveBeenCalledTimes(1);
		expect(done).toHaveBeenCalledWith('482913');
	});

	it('ignores letters and reads Persian and Arabic digits', () => {
		const { input } = setup();
		type(input, 'a1b۲٣');
		expect(input.value).toBe('123');
		expect(toDigits('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩')).toBe('01234567890123456789');
	});

	it('takes a pasted code with spaces over what was typed', () => {
		const { input, done } = setup();
		type(input, '9');
		paste(input, ' 123 456 ');
		expect(input.value).toBe('123456');
		expect(done).toHaveBeenCalledWith('123456');
	});

	it('takes an autofilled code in one go', () => {
		const { input, done } = setup();
		type(input, '654321');
		expect(boxes()).toBe('654321');
		expect(done).toHaveBeenCalledWith('654321');
	});
});
