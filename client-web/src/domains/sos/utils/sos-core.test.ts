import { describe, expect, it } from 'vitest';

import {
	canExtend,
	countdownLeft,
	effectiveStatus,
	holdProgress,
	isAlert,
	mergeSosState,
	parseSosBody,
	localDigits,
	sosMinutesLeft,
	timeLeftText,
	telTarget,
	type SosAlertState,
} from './sos-core';

const at = (iso: string) => new Date(iso);
const alert = (o: Partial<SosAlertState> = {}): SosAlertState => ({
	id: 's1',
	user_id: 'u1',
	status: 'active',
	started_at: '2026-12-19T14:20:00Z',
	expires_at: '2026-12-19T15:20:00Z',
	on_my_way: [],
	...o,
});

describe('parseSosBody', () => {
	it('reads a note and a shared phone', () => {
		expect(parseSosBody(JSON.stringify({ v: 1, note: ' help ', started_at: '2026-12-19T14:20:00Z', phone: '+90 532 000 00 00' }))).toEqual({
			v: 1,
			note: ' help ',
			started_at: '2026-12-19T14:20:00Z',
			phone: '+90 532 000 00 00',
		});
	});
	it('reads a contact request', () => {
		expect(parseSosBody(JSON.stringify({ v: 1, kind: 'contact_request', started_at: '2026-12-19T14:20:00Z' }))?.kind).toBe('contact_request');
	});
	it('refuses anything that is not a body', () => {
		expect(parseSosBody(undefined)).toBeNull();
		expect(parseSosBody('nope')).toBeNull();
		expect(parseSosBody(JSON.stringify({ v: 1 }))).toBeNull();
		expect(parseSosBody(JSON.stringify({ started_at: 'yesterday' }))).toBeNull();
	});
	it('cuts a note at 200 characters', () => {
		const b = parseSosBody(JSON.stringify({ v: 1, note: 'x'.repeat(500), started_at: '2026-12-19T14:20:00Z' }));
		expect(b?.note?.length).toBe(200);
	});
});

describe('state helpers', () => {
	it('tells an alert from a contact request', () => {
		expect(isAlert(alert())).toBe(true);
		expect(isAlert({ kind: 'contact_request', user_id: 'u1', status: 'waiting', started_at: 'x', on_my_way: [] })).toBe(false);
		expect(isAlert(undefined)).toBe(false);
	});
	it('an active SOS past its end reads as ended before the server says so', () => {
		expect(effectiveStatus(alert(), at('2026-12-19T14:40:00Z'))).toBe('active');
		expect(effectiveStatus(alert(), at('2026-12-19T15:20:01Z'))).toBe('ended');
		expect(effectiveStatus(alert({ status: 'safe' }), at('2026-12-19T14:40:00Z'))).toBe('safe');
	});
	it('counts the minutes left, never below 0', () => {
		expect(sosMinutesLeft(alert(), at('2026-12-19T14:28:00Z'))).toBe(52);
		expect(sosMinutesLeft(alert(), at('2026-12-19T16:00:00Z'))).toBe(0);
	});
	it('rounds to the nearest minute, so a fresh hour reads as 1 h and not 1 h 1 min', () => {
		expect(sosMinutesLeft(alert(), at('2026-12-19T14:19:58Z'))).toBe(60);
		expect(sosMinutesLeft(alert(), at('2026-12-19T14:19:20Z'))).toBe(61);
		expect(sosMinutesLeft(alert(), at('2026-12-19T15:19:50Z'))).toBe(1);
		expect(sosMinutesLeft(alert(), at('2026-12-19T15:19:59.9Z'))).toBe(1);
	});
	it('offers another hour only while 8 hours in all still hold', () => {
		expect(canExtend(alert())).toBe(true);
		expect(canExtend(alert({ expires_at: '2026-12-19T21:20:00Z' }))).toBe(true);
		expect(canExtend(alert({ expires_at: '2026-12-19T21:22:00Z' }))).toBe(false);
	});
	it('an older position never replaces a newer one, but a status change always applies', () => {
		const prev = alert({ lat: 1, lng: 2, updated_at: '2026-12-19T14:30:00Z' });
		const stale = alert({ lat: 9, lng: 9, updated_at: '2026-12-19T14:25:00Z' });
		expect(mergeSosState(prev, stale)).toMatchObject({ lat: 1, lng: 2 });
		expect(mergeSosState(prev, alert({ status: 'safe', updated_at: '2026-12-19T14:25:00Z' })).status).toBe('safe');
		expect(mergeSosState(undefined, stale)).toBe(stale);
	});
	it('only a plausible phone number becomes a tel link', () => {
		expect(telTarget('+90 532 000 00 00')).toBe('tel:+905320000000');
		expect(telTarget('javascript:alert(1)')).toBeNull();
		expect(telTarget('')).toBeNull();
		expect(telTarget(undefined)).toBeNull();
	});
});

describe('hold and countdown maths', () => {
	it('the hold fills over 2 seconds', () => {
		expect(holdProgress(0, 0)).toBe(0);
		expect(holdProgress(0, 1000)).toBe(0.5);
		expect(holdProgress(0, 2000)).toBe(1);
		expect(holdProgress(0, 9000)).toBe(1);
	});
	it('the countdown shows 5 down to 1, then 0', () => {
		expect(countdownLeft(0, 0)).toBe(5);
		expect(countdownLeft(0, 1)).toBe(5);
		expect(countdownLeft(0, 1001)).toBe(4);
		expect(countdownLeft(0, 4001)).toBe(1);
		expect(countdownLeft(0, 5000)).toBe(0);
	});
});

describe('time left text', () => {
	it('drops zero parts', () => {
		expect(timeLeftText(45, 'en')).toEqual({ key: 'left_minutes', values: { hours: '0', minutes: '45' } });
		expect(timeLeftText(60, 'en')).toMatchObject({ key: 'left_hours_only', values: { hours: '1' } });
		expect(timeLeftText(480, 'en')).toMatchObject({ key: 'left_hours_only', values: { hours: '8' } });
		expect(timeLeftText(65, 'en')).toEqual({ key: 'left_hours', values: { hours: '1', minutes: '5' } });
	});

	it('writes Persian digits for Persian and Latin digits for the rest', () => {
		expect(localDigits(1205, 'fa')).toBe('۱۲۰۵');
		expect(localDigits(1205, 'fa-IR')).toBe('۱۲۰۵');
		expect(localDigits(1205, 'ar')).toBe('1205');
		expect(timeLeftText(65, 'fa').values).toEqual({ hours: '۱', minutes: '۵' });
	});
});
