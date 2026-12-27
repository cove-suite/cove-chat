import type { BotLimitKey, BotLimitRange, BotLimits, BotLimitsPatch, BotPackageItem, BotPackagePolicy } from '../types/bot-packages.types';

/** The limits in the order they are shown, with their unit (units are not translated). */
export const LIMIT_FIELDS: { key: BotLimitKey; unit: string }[] = [
	{ key: 'memory_mb', unit: 'MB' },
	{ key: 'cpu_sec_per_minute', unit: 's' },
	{ key: 'call_ms', unit: 'ms' },
	{ key: 'calls_per_minute', unit: '' },
	{ key: 'http_per_minute', unit: '' },
	{ key: 'storage_kb', unit: 'KB' },
];

export type LimitDraft = Record<BotLimitKey, string>;

/** What the editor needs, or null when there is nothing to edit: a bot without code, or a server that cannot do it yet. */
export function limitEditor(item: BotPackageItem, policy: BotPackagePolicy) {
	if (!item.has_code || !item.package_limits || !policy.limit_ranges) return null;
	return {
		// A bot that was not approved for storage cannot be given any.
		fields: LIMIT_FIELDS.filter((f) => f.key !== 'storage_kb' || item.permissions.storage_kb > 0),
		ranges: policy.limit_ranges,
		package: item.package_limits,
	};
}

export const limitDraft = (l: BotLimits): LimitDraft =>
	Object.fromEntries(LIMIT_FIELDS.map((f) => [f.key, String(l[f.key])])) as LimitDraft;

export function limitValid(text: string, range: BotLimitRange): boolean {
	if (!/^\d{1,9}$/.test(text.trim())) return false;
	const n = Number(text);
	return n >= range.min && n <= range.max;
}

/**
 * The changes to send, only for fields that differ from what the bot runs under now. The package's own value is sent as
 * 0, so the bot follows its package again instead of being held at that number.
 */
export function limitPatch(draft: LimitDraft, current: BotLimits, fromPackage: BotLimits, keys: BotLimitKey[]): BotLimitsPatch {
	const out: BotLimitsPatch = {};
	for (const key of keys) {
		const n = Number(draft[key]);
		if (n !== current[key]) out[key] = n === fromPackage[key] ? 0 : n;
	}
	return out;
}
