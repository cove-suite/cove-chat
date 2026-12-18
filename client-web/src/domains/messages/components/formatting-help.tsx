import * as React from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@cove-suite/ui';
import { Trans, useTranslation } from 'react-i18next';

import { IconCode } from '@/components/icons/cove-extra-icons';
import { MarkdownText } from '@/components/markdown-text';

interface FormattingHelpProps {
	/** Classes of the composer's round icon buttons, so this one matches its neighbours. */
	buttonClass: string;
	iconSize: number;
}

/** One row of the cheat sheet: the syntax to type on the left, how it looks (or what it does) on the right. */
const SyntaxRow: React.FC<{ syntax: string; children: React.ReactNode }> = ({ syntax, children }) => (
	<>
		<code className="self-center font-mono text-xs break-all text-muted-foreground" dir="ltr">
			{syntax}
		</code>
		<div className="self-center text-sm">{children}</div>
	</>
);

/**
 * The composer's formatting help: an icon button that opens a short list of the Markdown, code and maths syntax.
 * The right column renders the examples with the real renderer, so it always shows what a message will look like.
 */
export const FormattingHelp: React.FC<FormattingHelpProps> = ({ buttonClass, iconSize }) => {
	const { t } = useTranslation();
	const label = t('chat.format_help.title');
	return (
		<Popover>
			<PopoverTrigger asChild>
				<button type="button" onMouseDown={(e) => e.preventDefault()} className={buttonClass} title={label} aria-label={label} data-testid="formatting-help-button">
					<IconCode size={iconSize} className="transition-transform group-hover:scale-110" />
				</button>
			</PopoverTrigger>
			<PopoverContent side="top" align="end" sideOffset={10} className="w-80 max-w-[calc(100vw-2rem)] p-4">
				<div className="mb-3 text-base font-semibold text-foreground">{label}</div>
				<div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-4 gap-y-2.5">
					<SyntaxRow syntax="**bold**">
						<MarkdownText text={`**${t('chat.format_help.bold')}**`} />
					</SyntaxRow>
					<SyntaxRow syntax="*italic*">
						<MarkdownText text={`*${t('chat.format_help.italic')}*`} />
					</SyntaxRow>
					<SyntaxRow syntax="`code`">
						<MarkdownText text={`\`${t('chat.format_help.code')}\``} />
					</SyntaxRow>
					<SyntaxRow syntax="```python">
						<span className="text-muted-foreground">{t('chat.format_help.code_block')}</span>
					</SyntaxRow>
					<SyntaxRow syntax="$a^2+b^2$">
						<MarkdownText text="$a^2+b^2$" />
					</SyntaxRow>
					<SyntaxRow syntax="$$\frac{1}{n}$$">
						<span className="text-muted-foreground">{t('chat.format_help.math_block')}</span>
					</SyntaxRow>
					<SyntaxRow syntax="> quote">
						<blockquote className="border-s-[3px] border-primary/60 ps-2.5 text-foreground/80">{t('chat.format_help.quote')}</blockquote>
					</SyntaxRow>
				</div>
				<p className="mt-3 text-xs leading-5 text-muted-foreground">
					<Trans
						i18nKey="chat.format_help.dollar_note"
						components={{ code: <code className="rounded border border-border bg-[var(--code-bg)] px-1 py-px font-mono text-foreground" dir="ltr" /> }}
					/>
				</p>
			</PopoverContent>
		</Popover>
	);
};
