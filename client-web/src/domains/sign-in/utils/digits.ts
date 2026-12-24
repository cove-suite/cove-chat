export const CODE_LENGTH = 6;

/** The digits of `raw` as ASCII, so Persian and Arabic keyboards work too. */
export const toDigits = (raw: string): string =>
	raw
		.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
		.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
		.replace(/\D/g, '');
