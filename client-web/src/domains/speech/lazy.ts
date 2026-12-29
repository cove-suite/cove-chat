import { createElement, lazy, Suspense } from 'react';

/** A received or own voice note, or a Whisper one that only exists as a blob in memory. */
export type VoiceOf =
	| { channelId: string; message: { id: string; sent_at: string; sender_id: string }; meta: { file_id: string; nonce: string; mime: string }; own?: boolean }
	| { blobUrl: string };

export type SpeechProps = ({ part: 'button' | 'body' } & VoiceOf) | { part: 'settings' };

const Views = lazy(() => import('./load').then((m) => m.load()));

/**
 * Voice messages as text: the button, the lines under the waveform and the settings section, loaded on first use
 * with their words. Nothing is shown until then, or where the browser cannot run it.
 */
export const Speech = (props: SpeechProps) => createElement(Suspense, { fallback: null }, createElement(Views, props));
