/** "Dec 3", with the year when it is not this one. Null for a missing or unreadable date. */
export function formatDay(iso: string | undefined, language: string): string | null {
	const date = iso ? new Date(iso) : null;
	if (!date || Number.isNaN(date.getTime())) return null;
	const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
	return new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric', year }).format(date);
}

/** "today", "yesterday", else the date. */
export function formatUsed(iso: string | undefined, language: string, now = new Date()): string | null {
	const day = formatDay(iso, language);
	if (!day) return null;
	const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
	const days = Math.round((midnight(new Date(iso!)) - midnight(now)) / 86_400_000);
	return days === 0 || days === -1 ? new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(days, 'day') : day;
}
