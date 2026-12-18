/** What a highlighted run is. Plain text has no kind. */
export type TokenKind = 'keyword' | 'string' | 'comment' | 'number' | 'type' | 'function';

/** One run of source text. Concatenating every `text` gives the original code back exactly. */
export interface Token {
	kind?: TokenKind;
	text: string;
}
