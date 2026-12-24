import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetProtectionState, useProtectionStore } from '@/domains/sign-in/store/protection.store';
import { wsConnect, wsDisconnect, wsWake } from './ws';

class FakeSocket {
	static CONNECTING = 0;
	static OPEN = 1;
	static CLOSED = 3;
	static all: FakeSocket[] = [];

	readyState = FakeSocket.CONNECTING;
	onclose: ((e: { code: number; reason: string }) => void) | null = null;

	constructor() {
		FakeSocket.all.push(this);
	}
	send() {}
	close() {}
	drop(code: number, reason = '') {
		this.readyState = FakeSocket.CLOSED;
		this.onclose?.({ code, reason });
	}
}

describe('a socket closed with 1008', () => {
	const unauthorized = vi.fn();

	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal('WebSocket', FakeSocket);
		vi.stubGlobal('SharedWorker', undefined);
		vi.spyOn(console, 'info').mockImplementation(() => {});
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		window.addEventListener('auth:unauthorized', unauthorized);
		FakeSocket.all = [];
		unauthorized.mockReset();
		resetProtectionState();
		wsConnect('t');
	});
	afterEach(() => {
		wsDisconnect();
		window.removeEventListener('auth:unauthorized', unauthorized);
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('for protection opens the gate, keeps the session and does not reconnect until asked', () => {
		FakeSocket.all[0].drop(1008, 'protection required');
		expect(useProtectionStore.getState()).toMatchObject({ blocked: true });
		expect(unauthorized).not.toHaveBeenCalled();
		vi.advanceTimersByTime(120_000);
		wsWake();
		expect(FakeSocket.all).toHaveLength(1);
		wsConnect('t');
		expect(FakeSocket.all).toHaveLength(2);
	});

	it('for any other reason ends the session as before', () => {
		FakeSocket.all[0].drop(1008, 'session ended');
		expect(unauthorized).toHaveBeenCalledOnce();
		expect(useProtectionStore.getState().refusedAt).toBeNull();
		vi.advanceTimersByTime(1_000);
		expect(FakeSocket.all).toHaveLength(2);
	});
});
