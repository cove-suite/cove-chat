import { useTranslation } from 'react-i18next';

import { Checkbox } from '@cove-suite/ui';
import { ALL_BOT_SCOPES, type BotScope } from '../types/bots.types';

/** `messages.send` -> `messages_send`, the i18n key form (dots would nest). */
export const scopeKey = (s: BotScope) => s.replace('.', '_');

export function ScopePicker({ value, onChange }: { value: BotScope[]; onChange: (v: BotScope[]) => void }) {
	const { t } = useTranslation();
	return (
		<div className="space-y-2">
			<p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('bots.channel.permissions')}</p>
			{ALL_BOT_SCOPES.map((scope) => {
				const checked = value.includes(scope);
				return (
					<label key={scope} className="flex cursor-pointer items-start gap-3 rounded-md p-1.5 hover:bg-accent">
						<Checkbox
							checked={checked}
							onCheckedChange={(c) => onChange(c ? [...value, scope] : value.filter((s) => s !== scope))}
							className="mt-0.5"
						/>
						<span className="min-w-0">
							<span className="block text-sm font-medium">{t(`bots.scope.${scopeKey(scope)}.label`)}</span>
							<span className="block text-xs text-muted-foreground">{t(`bots.scope.${scopeKey(scope)}.hint`)}</span>
						</span>
					</label>
				);
			})}
		</div>
	);
}
