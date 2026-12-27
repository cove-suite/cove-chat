import { Button, Input } from '@cove-suite/ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BotLimitsPatch, BotPackageItem, BotPackagePolicy } from '../types/bot-packages.types';
import { limitDraft, limitEditor, limitPatch, limitValid } from '../utils/bot-limits';

interface Props {
	item: BotPackageItem;
	policy: BotPackagePolicy;
	/** The caller may change them (admin or owner); others only see the values. */
	canChange: boolean;
	busy: boolean;
	onSave: (limits: BotLimitsPatch) => void;
}

/** How much of the server a code bot may use: one number per limit, between the server's bounds. */
export function BotLimitsForm({ item, policy, canChange, busy, onSave }: Props) {
	const { t } = useTranslation();
	const id = useId();
	const [draft, setDraft] = useState(() => limitDraft(item.limits));
	const editor = limitEditor(item, policy);
	if (!editor) return null;

	const { fields, ranges, package: own } = editor;
	const keys = fields.map((f) => f.key);
	const valid = keys.every((k) => limitValid(draft[k], ranges[k]) || draft[k] === String(item.limits[k]));
	const patch = valid ? limitPatch(draft, item.limits, own, keys) : {};
	const differs = keys.some((k) => draft[k] !== String(own[k]));

	return (
		<section className="space-y-2" data-testid="bot-limits">
			<h3 className="text-sm font-semibold text-foreground">{t('admin.bot_packages.limits.title')}</h3>
			<p className="text-xs leading-relaxed text-muted-foreground">{t('admin.bot_packages.limits.hint')}</p>
			<div className="divide-y divide-border rounded-lg border border-border">
				{fields.map(({ key, unit }) => {
					const wrong = !limitValid(draft[key], ranges[key]) && draft[key] !== String(item.limits[key]);
					return (
						<div key={key} className="flex items-center gap-3 px-3.5 py-2.5">
							<div className="min-w-0 flex-1">
								<label htmlFor={`${id}-${key}`} className="block text-sm font-medium text-foreground">
									{t(`admin.bot_packages.limits.${key}`)}
								</label>
								<p id={`${id}-${key}-hint`} className={wrong ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
									{wrong
										? t('admin.bot_packages.limits.range', { min: ranges[key].min, max: ranges[key].max })
										: t('admin.bot_packages.limits.from_package', { value: own[key], max: ranges[key].max })}
								</p>
							</div>
							{canChange && draft[key] !== String(own[key]) && (
								<Button
									variant="ghost"
									size="sm"
									disabled={busy}
									aria-label={t('admin.bot_packages.limits.reset_one', { name: t(`admin.bot_packages.limits.${key}`) })}
									onClick={() => setDraft((d) => ({ ...d, [key]: String(own[key]) }))}
								>
									{t('admin.bot_packages.limits.reset')}
								</Button>
							)}
							<div className="flex items-center gap-2" dir="ltr">
								<Input
									id={`${id}-${key}`}
									inputMode="numeric"
									className="w-24 text-end"
									value={draft[key]}
									disabled={busy || !canChange}
									aria-invalid={wrong}
									aria-describedby={`${id}-${key}-hint`}
									onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
								/>
								<span className="w-6 text-xs text-muted-foreground">{unit}</span>
							</div>
						</div>
					);
				})}
			</div>
			{canChange && (
				<div className="flex justify-end gap-2">
					{differs && (
						<Button size="sm" variant="outline" disabled={busy} onClick={() => setDraft(limitDraft(own))}>
							{t('admin.bot_packages.limits.reset_all')}
						</Button>
					)}
					<Button size="sm" disabled={busy || Object.keys(patch).length === 0} onClick={() => onSave(patch)}>
						{t('admin.bot_packages.limits.save')}
					</Button>
				</div>
			)}
		</section>
	);
}
