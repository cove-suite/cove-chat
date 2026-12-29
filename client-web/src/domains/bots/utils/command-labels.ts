import type { CommandLabels } from '../types/bots.types';

/** Anything with an a-z name and optional names and descriptions in other languages. */
export interface LabelledCommand {
	name: string;
	description?: string;
	labels?: CommandLabels;
}

/** The label language of an app language such as `fa` or `en-US`. */
export function commandLang(language: string | undefined): string {
	return language?.split('-')[0] || 'en';
}

/** How command names are compared: lower case, NFC, no ZWNJ, Arabic yeh and kaf as the Persian letters. */
export function foldCommand(value: string): string {
	return value
		.replace(/\u200C/g, '')
		.normalize('NFC')
		// The dotted capital I of Turkish lowers to a plain i, as the server does it.
		.replace(/\u0130/g, 'i')
		.toLowerCase()
		.replace(/[\u064A\u0649]/g, '\u06CC')
		.replace(/\u0643/g, '\u06A9');
}

/** Letters, marks, digits, `_` and `-`, with single ZWNJs only between them; no invisible characters; at most 32. */
export function isLabelName(value: string): boolean {
	return (
		/^[\p{L}\p{M}\p{N}_-]+(?:\u200C[\p{L}\p{M}\p{N}_-]+)*$/u.test(value) &&
		[...value].length <= 32 &&
		!/\p{Default_Ignorable_Code_Point}/u.test(value.replace(/\u200C/g, ''))
	);
}

const validName = (name: unknown): name is string => typeof name === 'string' && isLabelName(name);

/** The name to show in `lang`: its label, else the a-z name. A missing or malformed label is ignored. */
export function labelName(command: LabelledCommand, lang?: string): string {
	const name: unknown = lang ? command.labels?.[lang]?.name : undefined;
	return validName(name) ? name : command.name;
}

/** The description to show in `lang`: its label, else the normal one. */
export function labelDescription(command: LabelledCommand, lang?: string): string {
	const description: unknown = lang ? command.labels?.[lang]?.description : undefined;
	return typeof description === 'string' && description.trim() ? description : (command.description ?? '');
}

/** The valid label names of every language. */
export function allLabelNames(command: LabelledCommand): string[] {
	return Object.values(command.labels ?? {})
		.map((label): unknown => label?.name)
		.filter(validName);
}

/** Whether `word` (without the `/`) calls this command: its a-z name or a label in any language. */
export function answersTo(command: LabelledCommand, word: string): boolean {
	const folded = foldCommand(word);
	return command.name === word.toLowerCase() || allLabelNames(command).some((n) => foldCommand(n) === folded);
}

/** The command `word` calls: an exact a-z name wins, then a label of `lang`, then a label of any language. */
export function findCommand<T extends LabelledCommand>(commands: T[], word: string, lang?: string): T | undefined {
	const folded = foldCommand(word);
	return (
		commands.find((c) => c.name === word.toLowerCase()) ??
		commands.find((c) => foldCommand(labelName(c, lang)) === folded) ??
		commands.find((c) => answersTo(c, word))
	);
}
