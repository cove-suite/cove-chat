import { useCallback, useEffect, useRef, useState } from 'react';

import { COUNTDOWN_SECONDS, HOLD_MS, countdownLeft, holdProgress } from '../utils/sos-core';

const TICK_MS = 50;

/**
 * Press and hold. `begin` starts the clock, `end` lets go (the progress drops back to 0 and nothing is sent), and
 * holding for the whole `ms` calls `onComplete` once. Works the same for a pointer and for a held key: both just call
 * `begin` and `end`.
 */
export function useHold(onComplete: () => void, ms: number = HOLD_MS) {
	const [progress, setProgress] = useState(0);
	const [holding, setHolding] = useState(false);
	const timer = useRef<ReturnType<typeof setInterval> | null>(null);
	const done = useRef(onComplete);
	useEffect(() => {
		done.current = onComplete;
	});

	const stop = useCallback(() => {
		if (timer.current) clearInterval(timer.current);
		timer.current = null;
		setHolding(false);
		setProgress(0);
	}, []);

	const begin = useCallback(() => {
		if (timer.current) return;
		const startedAt = Date.now();
		setHolding(true);
		timer.current = setInterval(() => {
			const p = holdProgress(startedAt, Date.now(), ms);
			setProgress(p);
			if (p >= 1) {
				if (timer.current) clearInterval(timer.current);
				timer.current = null;
				setHolding(false);
				done.current();
			}
		}, TICK_MS);
	}, [ms]);

	useEffect(() => stop, [stop]);

	return { progress, holding, begin, end: stop };
}

/**
 * A countdown from `seconds`: `left` goes 5, 4, 3, 2, 1 and `onDone` runs once when it reaches 0. It starts when the
 * component using it mounts and stops when it unmounts, so a cancelled countdown simply starts over the next time.
 */
export function useCountdown(onDone: () => void, seconds: number = COUNTDOWN_SECONDS) {
	const [left, setLeft] = useState(seconds);
	const done = useRef(onDone);
	useEffect(() => {
		done.current = onDone;
	});

	useEffect(() => {
		const startedAt = Date.now();
		let fired = false;
		const timer = setInterval(() => {
			const l = countdownLeft(startedAt, Date.now(), seconds);
			setLeft(l);
			if (l <= 0 && !fired) {
				fired = true;
				clearInterval(timer);
				done.current();
			}
		}, 200);
		return () => clearInterval(timer);
	}, [seconds]);

	return left;
}
