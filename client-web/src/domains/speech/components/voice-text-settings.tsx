import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@cove-suite/ui';

import { SettingRow, SwitchRow } from '@/components/setting-row';
import { downloadModel, ensureHelpers, refreshStored, removeModel, stopDownload, useDownloads } from '../downloads.store';
import { megabytes, modelName } from '../format';
import { baseLang, modelById, modelFor, MODELS, type Model } from '../manifest';
import { useSpeechSettings } from '../settings.store';

const SHOWN = 4;
const COMMON = ['en-fa', 'tr-az', 'ar', 'en-ru-uk', 'en-es-it-pt'];

/** The models listed before "More languages": those here or on their way, then the likely ones. */
function firstModels(appLang: string, busy: string[]): Model[] {
	const mine = modelFor(MODELS.flatMap((m) => m.langs).find((c) => baseLang(c) === appLang) ?? 'en', new Set());
	const ids = [...new Set([...busy, ...(mine ? [mine.id] : []), ...COMMON])];
	return ids.slice(0, Math.max(SHOWN, busy.length)).flatMap((id) => modelById(id) ?? []);
}

export function VoiceTextSettings() {
	const { t, i18n } = useTranslation();
	const { autoShow, findLanguage, set } = useSpeechSettings();
	const { stored, running, failed } = useDownloads();
	const [all, setAll] = useState(false);
	const ui = i18n.language;

	useEffect(() => {
		refreshStored().catch(() => {});
	}, []);

	const download = (id: string) => {
		// The small files too, so that the language works without a connection. A failure shows on the row.
		ensureHelpers(findLanguage).catch(() => {});
		downloadModel(id).catch(() => {});
	};

	const busy = MODELS.filter((m) => stored.has(m.id) || running[m.id]).map((m) => m.id);
	// The order is fixed while the page is open, so that a row does not move when pressed.
	const [first] = useState(() => firstModels(baseLang(ui), []));
	const listed = all ? MODELS : [...first, ...busy.filter((id) => !first.some((m) => m.id === id)).flatMap((id) => modelById(id) ?? [])];

	const row = (model: Model) => {
		const progress = running[model.id];
		const size = megabytes(ui, model.size);
		const here = stored.has(model.id);
		const problem = failed[model.id];
		const description = progress
			? t('speech.settings.downloading')
			: here
				? t('speech.settings.on_device', { size })
				: problem
					? `${t(`speech.${problem}`)} ${t('speech.settings.size', { size })}`
					: t('speech.settings.size', { size });
		const name = modelName(ui, model);
		return (
			<SettingRow key={model.id} title={name} description={description}>
				<div className="flex items-center gap-3">
					{progress && (
						<>
							<div
								className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary sm:w-28"
								role="progressbar"
								aria-label={name}
								aria-valuemin={0}
								aria-valuemax={100}
								aria-valuenow={Math.round((100 * progress.loaded) / progress.total)}
							>
								<div className="h-full bg-primary" style={{ width: `${(100 * progress.loaded) / progress.total}%` }} />
							</div>
							<span className="text-xs tabular-nums text-muted-foreground">
								{t('speech.settings.progress', { loaded: megabytes(ui, progress.loaded), total: size })}
							</span>
						</>
					)}
					<Button
						type="button"
						size="sm"
						variant="outline"
						onClick={() => (progress ? stopDownload(model.id) : here ? void removeModel(model.id) : download(model.id))}
					>
						{t(progress ? 'speech.settings.stop' : here ? 'speech.settings.remove' : 'speech.settings.download')}
					</Button>
				</div>
			</SettingRow>
		);
	};

	return (
		<>
			<section>
				<h3 className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{t('speech.settings.title')}</h3>
				<p className="mb-3 text-xs text-muted-foreground">{t('speech.settings.private')}</p>
				<div className="divide-y divide-border/60 overflow-hidden rounded-xl bg-card px-4">
					<SwitchRow
						title={t('speech.settings.auto')}
						description={t('speech.settings.auto_hint')}
						checked={autoShow}
						onCheckedChange={(on) => set({ autoShow: on })}
					/>
					<SwitchRow
						title={t('speech.settings.find')}
						description={t('speech.settings.find_hint')}
						checked={findLanguage}
						onCheckedChange={(on) => set({ findLanguage: on })}
					/>
				</div>
			</section>
			<section>
				<h3 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{t('speech.settings.languages')}</h3>
				<div className="divide-y divide-border/60 overflow-hidden rounded-xl bg-card px-4">{listed.map(row)}</div>
				{!all && (
					<Button type="button" variant="ghost" className="mt-2 text-link" onClick={() => setAll(true)}>
						{t('speech.settings.more')}
					</Button>
				)}
			</section>
		</>
	);
}
