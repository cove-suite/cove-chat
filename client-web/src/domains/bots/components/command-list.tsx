import { cn } from '@/lib/utils';

import { useTranslation } from 'react-i18next';

import { commandLang, labelDescription, labelName, type LabelledCommand } from '../utils/command-labels';

interface CommandListProps {
	commands: LabelledCommand[];
	className?: string;
	testId?: string;
}

/**
 * A bot's commands as a list: the name in its own line (always left-to-right, never squeezed) with the description
 * under it. A long description wraps inside the width, breaks a very long word instead of overflowing, and follows
 * the text direction of the app. Used by the bot profile, the install review, and the marketplace and uploaded-bot
 * details.
 */
export function CommandList({ commands, className, testId }: CommandListProps) {
	const { i18n } = useTranslation();
	const lang = commandLang(i18n?.language);
	return (
		<ul className={cn('min-w-0 space-y-2', className)} data-testid={testId}>
			{commands.map((c) => {
				const name = labelName(c, lang);
				const description = labelDescription(c, lang);
				return (
					<li key={c.name} className="min-w-0">
						<span dir="ltr" className="block truncate font-mono text-sm text-foreground">
							{name === c.name ? `/${name}` : <bdi>/{name}</bdi>}
						</span>
						{description && (
							<span className="block min-w-0 whitespace-normal break-words text-sm leading-snug text-muted-foreground [overflow-wrap:anywhere]">
								{description}
							</span>
						)}
					</li>
				);
			})}
		</ul>
	);
}
