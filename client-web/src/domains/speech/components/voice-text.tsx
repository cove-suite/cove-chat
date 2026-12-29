import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { IconChevronUp, IconLoader } from '@cove-suite/icons';

import { IconVoiceText } from '@/components/icons/voice-text';
import { useDownloads } from '../downloads.store';
import { languageName, megabytes } from '../format';
import { modelById } from '../manifest';
import { useSpeechSettings } from '../settings.store';
import { forget, readAloud, toggle, useSpeech, type VoiceItem, type VoiceSource } from '../speech.store';

export interface VoiceTextProps extends Omit<VoiceSource, 'key'> {
	id: string;
	/** Inside an own message bubble. */
	own?: boolean;
	/** Set for a received message, for "show text for new voice messages". */
	sentAt?: string;
}

const sourceOf = ({ id, channelId, persist, audio }: VoiceTextProps): VoiceSource => ({ key: id, channelId, persist, audio });

/** The button at the end of the waveform. */
export function VoiceTextButton(props: VoiceTextProps) {
	const { t } = useTranslation();
	const item = useSpeech((s) => s.items[props.id]);
	const autoShow = useSpeechSettings((s) => s.autoShow);
	const { id, sentAt, persist } = props;

	useEffect(() => {
		// Only what was sent since the app was opened counts as new.
		if (!autoShow || !sentAt || !(Date.parse(sentAt) >= performance.timeOrigin) || useSpeech.getState().items[id]) return;
		void readAloud(sourceOf(props), false);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [autoShow, id, sentAt]);

	// Nothing of a Whisper message outlives its bubble.
	useEffect(() => (persist ? undefined : () => forget(id)), [id, persist]);

	const working = item?.phase === 'working';
	const open = item?.phase === 'done' && item.shown;
	const press = () => {
		if (working) forget(id);
		else if (item?.phase === 'done') toggle(id);
		else void readAloud(sourceOf(props), true);
	};
	const label = t(working ? 'speech.stop' : open ? 'speech.hide' : 'speech.show');

	return (
		<button
			type="button"
			onClick={(e) => {
				e.stopPropagation();
				press();
			}}
			className="relative flex h-8 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[9px] transition active:scale-95"
			aria-label={label}
			title={label}
			aria-expanded={item?.phase === 'done' ? item.shown : undefined}
			aria-busy={working || undefined}
			data-testid="voice-text-button"
		>
			<span className="absolute inset-0 rounded-[inherit] bg-current opacity-10" aria-hidden="true" />
			{working ? (
				<IconLoader size={18} className="animate-spin motion-reduce:animate-none" />
			) : open ? (
				<IconChevronUp size={20} />
			) : (
				<IconVoiceText size={20} />
			)}
		</button>
	);
}

const PROBLEMS: Record<Exclude<NonNullable<VoiceItem['problem']>, 'other'>, string> = {
	offline: 'speech.offline',
	stopped: 'speech.stopped',
	space: 'speech.space',
	failed: 'speech.failed',
};

/** The lines under the waveform: the text, the download, or what went wrong. */
export function VoiceTextBody(props: VoiceTextProps) {
	const { t, i18n } = useTranslation();
	const item = useSpeech((s) => s.items[props.id]);
	const progress = useDownloads((s) => (item?.phase === 'working' && item.model ? s.running[item.model] : undefined));
	if (!item?.shown) return null;

	const ui = i18n.language;
	const action = (label: string) => (
		<button
			type="button"
			onClick={(e) => {
				e.stopPropagation();
				void readAloud(sourceOf(props), true);
			}}
			className={`cursor-pointer font-semibold underline-offset-2 hover:underline ${props.own ? 'underline' : 'text-link'}`}
		>
			{label}
		</button>
	);
	const note = 'pt-1.5 text-start text-[13px] leading-snug opacity-80';

	let line;
	if (item.phase === 'working') {
		if (!progress) return null;
		const sizes = { loaded: megabytes(ui, progress.loaded), total: megabytes(ui, progress.total) };
		line = (
			<p dir="auto" className={note}>
				{item.lang ? t('speech.downloading', { ...sizes, language: languageName(ui, item.lang) }) : t('speech.downloading_first', sizes)}
			</p>
		);
	} else if (item.phase === 'error') {
		const model = item.problem === 'other' && item.model ? modelById(item.model) : undefined;
		line = (
			<p dir="auto" className={note} role="status">
				{model && item.lang ? (
					<>
						{t('speech.sounds_like', { language: languageName(ui, item.lang) })}{' '}
						{action(t('speech.download_it', { size: megabytes(ui, model.size) }))}
					</>
				) : (
					<>
						{t(PROBLEMS[item.problem === 'other' || !item.problem ? 'failed' : item.problem])} {action(t('speech.retry'))}
					</>
				)}
			</p>
		);
	} else if (!item.text) {
		line = (
			<p dir="auto" className={note} role="status">
				{t('speech.no_speech')}
			</p>
		);
	} else {
		line = (
			<p
				dir="auto"
				className="cursor-text select-text whitespace-pre-wrap break-words pt-2 text-start text-[15px] leading-relaxed"
				data-testid="voice-text"
			>
				{item.text}
			</p>
		);
	}
	return <div data-voice-text="" className="peer animate-in fade-in-0 slide-in-from-top-1 motion-reduce:animate-none">{line}</div>;
}
