import { useState, type Ref } from 'react';

import { cn } from '@/lib/utils';
import { CODE_LENGTH, toDigits } from '../utils/digits';

interface CodeInputProps {
	value: string;
	onChange: (value: string) => void;
	/** Called when the last digit goes in. */
	onComplete?: (value: string) => void;
	/** Already-translated accessible name. */
	label: string;
	invalid?: boolean;
	describedBy?: string;
	/** Read-only rather than disabled, so the field keeps focus while the code is checked. */
	busy?: boolean;
	ref?: Ref<HTMLInputElement>;
}

/** A one-time code shown as six boxes over one real input, always left to right. */
export function CodeInput({ value, onChange, onComplete, label, invalid, describedBy, busy, ref }: CodeInputProps) {
	const [focused, setFocused] = useState(false);

	const update = (raw: string) => {
		const next = toDigits(raw).slice(0, CODE_LENGTH);
		if (next === value) return;
		onChange(next);
		if (next.length === CODE_LENGTH) onComplete?.(next);
	};

	return (
		<div dir="ltr" className="relative mx-auto flex w-fit gap-2">
			{Array.from({ length: CODE_LENGTH }, (_, i) => (
				<div
					key={i}
					aria-hidden="true"
					data-testid="code-box"
					className={cn(
						'flex h-12 w-10 items-center justify-center rounded-lg border border-field text-xl font-semibold text-foreground',
						invalid && 'border-destructive',
						focused && i === Math.min(value.length, CODE_LENGTH - 1) && 'border-primary ring-1 ring-primary',
					)}
				>
					{value[i]}
				</div>
			))}
			<input
				ref={ref}
				type="text"
				inputMode="numeric"
				autoComplete="one-time-code"
				autoCorrect="off"
				spellCheck={false}
				autoFocus
				readOnly={busy}
				aria-label={label}
				aria-invalid={invalid || undefined}
				aria-describedby={describedBy}
				value={value}
				onChange={(e) => update(e.target.value)}
				onPaste={(e) => {
					// A whole pasted code replaces what was typed, however it was spaced.
					const pasted = toDigits(e.clipboardData.getData('text'));
					if (pasted.length !== CODE_LENGTH) return;
					e.preventDefault();
					if (!busy) update(pasted);
				}}
				onSelect={(e) => {
					// The caret is invisible, so typing always continues at the end.
					const el = e.currentTarget;
					if (el.selectionStart === el.selectionEnd && el.selectionStart !== el.value.length) {
						el.setSelectionRange(el.value.length, el.value.length);
					}
				}}
				onFocus={() => setFocused(true)}
				onBlur={() => setFocused(false)}
				className="absolute inset-0 h-full w-full bg-transparent text-base text-transparent caret-transparent outline-none selection:bg-transparent"
			/>
		</div>
	);
}
