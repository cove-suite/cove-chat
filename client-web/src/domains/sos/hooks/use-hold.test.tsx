import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async (importOriginal) => ({
	...(await importOriginal<typeof import('react-i18next')>()),
	useTranslation: () => ({ t: (k: string) => k }),
}));

import { HoldButton } from '../components/hold-button';
import { useCountdown, useHold } from './use-hold';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useHold', () => {
	it('completes only after the full 2 seconds', () => {
		const done = vi.fn();
		const { result } = renderHook(() => useHold(done));
		act(() => result.current.begin());
		act(() => void vi.advanceTimersByTime(1900));
		expect(done).not.toHaveBeenCalled();
		expect(result.current.progress).toBeGreaterThan(0.9);
		act(() => void vi.advanceTimersByTime(200));
		expect(done).toHaveBeenCalledTimes(1);
	});

	it('letting go early sends nothing and empties the ring', () => {
		const done = vi.fn();
		const { result } = renderHook(() => useHold(done));
		act(() => result.current.begin());
		act(() => void vi.advanceTimersByTime(1500));
		act(() => result.current.end());
		expect(result.current.progress).toBe(0);
		act(() => void vi.advanceTimersByTime(5000));
		expect(done).not.toHaveBeenCalled();
	});
});

describe('HoldButton', () => {
	it('a held Space key sends, a quick tap does not', () => {
		const done = vi.fn();
		render(<HoldButton onComplete={done} />);
		const btn = screen.getByTestId('sos-hold');
		fireEvent.keyDown(btn, { key: ' ' });
		act(() => void vi.advanceTimersByTime(500));
		fireEvent.keyUp(btn, { key: ' ' });
		act(() => void vi.advanceTimersByTime(3000));
		expect(done).not.toHaveBeenCalled();

		fireEvent.keyDown(btn, { key: 'Enter' });
		act(() => void vi.advanceTimersByTime(2100));
		expect(done).toHaveBeenCalledTimes(1);
	});

	it('a repeated keydown does not restart the hold', () => {
		const done = vi.fn();
		render(<HoldButton onComplete={done} />);
		const btn = screen.getByTestId('sos-hold');
		fireEvent.keyDown(btn, { key: ' ' });
		act(() => void vi.advanceTimersByTime(1000));
		fireEvent.keyDown(btn, { key: ' ', repeat: true });
		act(() => void vi.advanceTimersByTime(1100));
		expect(done).toHaveBeenCalledTimes(1);
	});

	it('a pointer held for 2 seconds sends; losing focus stops it', () => {
		const done = vi.fn();
		render(<HoldButton onComplete={done} />);
		const btn = screen.getByTestId('sos-hold');
		fireEvent.pointerDown(btn);
		act(() => void vi.advanceTimersByTime(1000));
		fireEvent.blur(btn);
		act(() => void vi.advanceTimersByTime(3000));
		expect(done).not.toHaveBeenCalled();
		fireEvent.pointerDown(btn);
		act(() => void vi.advanceTimersByTime(2100));
		expect(done).toHaveBeenCalledTimes(1);
	});

	it('is inert while disabled', () => {
		const done = vi.fn();
		render(<HoldButton onComplete={done} disabled />);
		fireEvent.keyDown(screen.getByTestId('sos-hold'), { key: ' ' });
		act(() => void vi.advanceTimersByTime(3000));
		expect(done).not.toHaveBeenCalled();
	});
});

describe('useCountdown', () => {
	it('counts 5 to 1 and fires once at 0', () => {
		const done = vi.fn();
		const { result } = renderHook(() => useCountdown(done));
		expect(result.current).toBe(5);
		act(() => void vi.advanceTimersByTime(1200));
		expect(result.current).toBe(4);
		act(() => void vi.advanceTimersByTime(3600));
		expect(result.current).toBe(1);
		expect(done).not.toHaveBeenCalled();
		act(() => void vi.advanceTimersByTime(400));
		expect(result.current).toBe(0);
		act(() => void vi.advanceTimersByTime(5000));
		expect(done).toHaveBeenCalledTimes(1);
	});

	it('unmounting (Cancel) stops it without sending', () => {
		const done = vi.fn();
		const { unmount } = renderHook(() => useCountdown(done));
		act(() => void vi.advanceTimersByTime(3000));
		unmount();
		act(() => void vi.advanceTimersByTime(10_000));
		expect(done).not.toHaveBeenCalled();
	});
});
