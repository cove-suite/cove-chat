import * as React from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { MarkdownText } from '@/components/markdown-text';
import { formattingGuideUrl } from './formatting-guide-url';

/** One row of the cheat sheet: the style's name, the syntax to type, and how it looks. */
const SyntaxRow: React.FC<{ name: string; syntax: string; children: React.ReactNode }> = ({ name, syntax, children }) => (
	<tr className="border-t border-border">
		<th scope="row" className="break-words py-2 pe-3 text-start font-normal">
			{name}
		</th>
		<td className="py-2 pe-3">
			<code className="font-mono text-[13px] break-all text-muted-foreground" dir="ltr">
				{syntax}
			</code>
		</td>
		<td className="h-[38px] break-words py-2">{children}</td>
	</tr>
);

/**
 * Settings > Formatting: the Markdown, code and maths syntax a message understands. The last column renders the
 * examples with the real renderer, so it always shows what a message will look like.
 */
export const FormattingTab: React.FC = () => {
	const { t, i18n } = useTranslation();
	const heading = 'pb-2 pe-3 text-start text-[13px] font-medium text-muted-foreground';
	return (
		<div className="max-w-2xl">
			<h2 className="mb-3.5 text-lg font-semibold text-foreground">{t('settings.formatting')}</h2>
			<table className="w-full table-fixed border-collapse text-sm text-foreground">
				<thead>
					<tr>
						<th scope="col" className={`${heading} w-[28%] sm:w-[130px]`}>
							{t('chat.format_help.style')}
						</th>
						<th scope="col" className={`${heading} w-[40%] sm:w-[240px]`}>
							{t('chat.format_help.type')}
						</th>
						<th scope="col" className={heading}>
							{t('chat.format_help.get')}
						</th>
					</tr>
				</thead>
				<tbody>
					<SyntaxRow name={t('chat.format_help.row_bold')} syntax="**bold**">
						<MarkdownText text={`**${t('chat.format_help.bold')}**`} />
					</SyntaxRow>
					<SyntaxRow name={t('chat.format_help.row_italic')} syntax="*italic*">
						<MarkdownText text={`*${t('chat.format_help.italic')}*`} />
					</SyntaxRow>
					<SyntaxRow name={t('chat.format_help.row_underline')} syntax="++underline++">
						<MarkdownText text={`++${t('chat.format_help.underline')}++`} />
					</SyntaxRow>
					<SyntaxRow name={t('chat.format_help.row_hidden')} syntax="||hidden||">
						<MarkdownText text={`||${t('chat.format_help.hidden')}||`} />
					</SyntaxRow>
					<SyntaxRow name={t('chat.format_help.row_strike')} syntax="~~done~~">
						<MarkdownText text={`~~${t('chat.format_help.done')}~~`} />
					</SyntaxRow>
					<SyntaxRow name={t('chat.format_help.row_code')} syntax="`code`">
						<MarkdownText text={`\`${t('chat.format_help.code')}\``} />
					</SyntaxRow>
					<SyntaxRow name={t('chat.format_help.row_link')} syntax="[Cove](https://covechat.dev)">
						<MarkdownText text="[Cove](https://covechat.dev)" />
					</SyntaxRow>
					<SyntaxRow name={t('chat.format_help.row_quote')} syntax="> quote">
						<MarkdownText text={`> ${t('chat.format_help.quote')}`} />
					</SyntaxRow>
					<SyntaxRow name={t('chat.format_help.row_code_block')} syntax="```python">
						<span className="text-muted-foreground">{t('chat.format_help.code_block')}</span>
					</SyntaxRow>
					<SyntaxRow name={t('chat.format_help.row_math')} syntax="$a^2 + b^2$">
						<MarkdownText text="$a^2 + b^2$" />
					</SyntaxRow>
				</tbody>
			</table>
			<div className="border-t border-border pt-3.5">
				<p className="text-xs leading-5 text-muted-foreground">
					<Trans
						i18nKey="chat.format_help.dollar_note"
						components={{ code: <code className="rounded border border-border bg-[var(--code-bg)] px-1 py-px font-mono text-foreground" dir="ltr" style={{ unicodeBidi: 'isolate' }} /> }}
					/>
				</p>
				<a href={formattingGuideUrl(i18n.language)} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-sm text-link underline">
					{t('chat.format_help.guide')}
				</a>
			</div>
		</div>
	);
};
