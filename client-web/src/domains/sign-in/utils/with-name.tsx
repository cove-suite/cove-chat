const MARK = '\u0000';

/** A translated line with an admin-written name in it, kept apart from the words around it for right-to-left text. */
export function withName(translate: (name: string) => string, name: string) {
	const [before, after = ''] = translate(MARK).split(MARK);
	return (
		<>
			{before}
			<bdi dir="auto">{name}</bdi>
			{after}
		</>
	);
}
