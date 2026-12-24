/**
 * Opens the call microphone with the voice settings and keeps a running call in step with them. Loaded on demand (the
 * call managers import it dynamically) to stay out of the entry chunk.
 */

import { toast } from 'sonner';
import i18n from '@/i18n';
import { useAppStore } from '@/store/app.slice';
import { useVoiceStore } from '@/store/voiceStore';
import { wsSendCallTrackState } from '@/ws';

const PROCESSING = ['echoCancellation', 'noiseSuppression', 'autoGainControl'] as const;

export type MicSettings = Record<(typeof PROCESSING)[number], boolean> & { preferredMicId: string };

/** The call side of the microphone, implemented by both call managers. */
export interface MicHost {
	tag: 'RTC' | 'UDP';
	/** Changes when the call does; a device that opens for an earlier call is closed again. */
	session(): unknown;
	/** The track being sent, or null once there is none (call over). */
	current(): MediaStreamTrack | null;
	/** Starts sending the first track. */
	add(track: MediaStreamTrack): void;
	/** Sends `track` instead of the current one; the old one is stopped here afterwards. */
	replace(track: MediaStreamTrack): Promise<void> | void;
	/** Forgets a current track that was released and could not be opened again. */
	drop(): void;
}

function failed(host: MicHost, err: unknown): void {
	useVoiceStore.getState().addLog(`[${host.tag}] Microphone failed: ${err}`);
	toast.error(i18n.t('call.micError'));
}

export function micSettings(): MicSettings {
	const { preferredMicId, echoCancellation, noiseSuppression, autoGainControl } = useAppStore.getState();
	return { preferredMicId, echoCancellation, noiseSuppression, autoGainControl };
}

const sameSettings = (a: MicSettings, b: MicSettings) => a.preferredMicId === b.preferredMicId && PROCESSING.every((k) => a[k] === b[k]);

/** Opens the chosen microphone, or the default one when the remembered device is unplugged. */
export async function openMicrophone(settings: MicSettings, extra?: MediaTrackConstraints): Promise<MediaStreamTrack | undefined> {
	const { preferredMicId, ...processing } = settings;
	const base: MediaTrackConstraints = { ...processing, ...extra };
	let stream: MediaStream;
	try {
		stream = await navigator.mediaDevices.getUserMedia({
			audio: preferredMicId && preferredMicId !== 'default' ? { ...base, deviceId: { exact: preferredMicId } } : base,
		});
	} catch (err) {
		if (err instanceof DOMException && err.name === 'OverconstrainedError') stream = await navigator.mediaDevices.getUserMedia({ audio: base });
		else throw err;
	}
	return stream.getAudioTracks()[0];
}

/**
 * A browser may hand a second capture of an open device the processing of the first one. Detected from the track
 * settings, so the device can be released and opened again.
 */
function processingIgnored(track: MediaStreamTrack, old: MediaStreamTrack, want: MicSettings): boolean {
	const now = track.getSettings?.() ?? {};
	if (now.deviceId !== old.getSettings?.().deviceId) return false;
	return PROCESSING.some((k) => typeof now[k] === 'boolean' && now[k] !== want[k]);
}

/** The parts of the WebRTC manager that sending the microphone touches. */
export interface RtcMicOwner {
	publishPC: RTCPeerConnection | null;
	localAudioTrack: MediaStreamTrack | null;
	localAudioSender: RTCRtpSender | null;
	localAnalyser: AnalyserNode | null;
	setupLocalAnalyser(track: MediaStreamTrack): void;
	createLocalStream(): MediaStream;
	renegotiatePublish(): Promise<void>;
}

/** The same for the UDP manager. */
export interface UdpMicOwner {
	bridge: unknown;
	micTrack: MediaStreamTrack | null;
	micCapture: { stop: () => void } | null;
	localAnalyser: AnalyserNode | null;
	startAudioEncoder(track: MediaStreamTrack): { track: MediaStreamTrack; stop: () => void };
	setupLocalAnalyser(track: MediaStreamTrack): void;
	localStream(): MediaStream;
}

const show = (localStream: MediaStream) => useVoiceStore.getState()._setInternalState({ localStream });

export function startRtcMicrophone(owner: RtcMicOwner, muted: boolean): Promise<(() => void) | null> {
	const send = (track: MediaStreamTrack) => {
		owner.localAudioTrack = track;
		owner.setupLocalAnalyser(track);
		show(owner.createLocalStream());
	};
	return startMicrophone(
		{
			tag: 'RTC',
			session: () => owner.publishPC,
			current: () => owner.localAudioTrack,
			add: (track) => {
				send(track);
				owner.localAudioSender = owner.publishPC!.addTrack(track, owner.createLocalStream());
			},
			replace: async (track) => {
				const old = owner.localAudioTrack;
				await owner.localAudioSender?.replaceTrack(track);
				if (old && owner.localAudioTrack === old) send(track);
			},
			drop: () => {
				if (owner.localAudioSender) owner.publishPC?.removeTrack(owner.localAudioSender);
				owner.localAudioSender = owner.localAudioTrack = owner.localAnalyser = null;
				show(owner.createLocalStream());
				void owner.renegotiatePublish();
			},
		},
		muted,
	);
}

export function startUdpMicrophone(owner: UdpMicOwner): Promise<(() => void) | null> {
	// The new capture runs before the old one is stopped.
	const send = (track: MediaStreamTrack) => {
		const capture = owner.startAudioEncoder(track);
		owner.micCapture?.stop();
		owner.micCapture = capture;
		owner.micTrack = track;
		owner.setupLocalAnalyser(track);
		show(owner.localStream());
	};
	return startMicrophone(
		{
			tag: 'UDP',
			session: () => owner.bridge,
			current: () => owner.micTrack,
			add: send,
			replace: send,
			drop: () => {
				owner.micCapture?.stop();
				owner.micCapture = owner.micTrack = owner.localAnalyser = null;
				show(owner.localStream());
			},
		},
		false,
		{ channelCount: 1 },
	);
}

/**
 * Opens the microphone for a call, hands it to the host and follows the settings from then on.
 *
 * @returns stops following, or null when no track is being sent (the user has been told why)
 */
export async function startMicrophone(host: MicHost, muted: boolean, extra?: MediaTrackConstraints): Promise<(() => void) | null> {
	const session = host.session();
	const used = micSettings();
	try {
		const track = await openMicrophone(used, extra);
		if (!track) return null;
		if (host.session() !== session) {
			track.stop(); // the call ended while the device was opening
			return null;
		}
		track.enabled = !muted;
		host.add(track);
		return followMicrophone(host, used, extra);
	} catch (err) {
		failed(host, err);
		return null;
	}
}

/**
 * Applies changes of the microphone or its processing to a running call. One capture is opened at a time; changes made
 * meanwhile are picked up afterwards, so only the latest settings win.
 *
 * @param used - the settings the current track was opened with
 * @returns stops following
 */
export function followMicrophone(host: MicHost, used: MicSettings, extra?: MediaTrackConstraints): () => void {
	let running = false;
	let stopped = false;
	const keepMute = (track: MediaStreamTrack) => {
		track.enabled = !useVoiceStore.getState().isMuted;
	};

	const swap = async (old: MediaStreamTrack, want: MicSettings) => {
		let track: MediaStreamTrack | undefined;
		let released = false;
		const open = async (settings: MicSettings) => {
			const opened = await openMicrophone(settings, extra);
			if (!opened) throw new Error('no audio track');
			return opened;
		};
		const send = async (next: MediaStreamTrack) => {
			// The call may have ended (or the track changed) while the device was opening.
			if (stopped || host.current() !== old) {
				next.stop();
				return false;
			}
			keepMute(next);
			await host.replace(next);
			// Not taken over: the call ended during the switch.
			if (host.current() !== next) {
				next.stop();
				return false;
			}
			keepMute(next); // mute may have been pressed during the switch
			old.stop();
			return true;
		};
		try {
			track = await open(want);
			if (!stopped && processingIgnored(track, old, want)) {
				track.stop();
				old.stop();
				released = true;
				track = await open(want);
			}
			if (await send(track)) used = want;
		} catch (err) {
			track?.stop();
			used = want; // do not retry until something changes again
			failed(host, err);
			if (!released) return;
			try {
				track = await open({ ...want, preferredMicId: old.getSettings?.().deviceId ?? 'default' });
				await send(track);
			} catch {
				track?.stop();
				const { activeChannelId, _setInternalState } = useVoiceStore.getState();
				if (stopped || host.current() !== old || !activeChannelId) return;
				host.drop();
				_setInternalState({ isMuted: true });
				wsSendCallTrackState(activeChannelId, 'audio', false);
			}
		}
	};

	const refresh = async () => {
		if (running) return;
		running = true;
		let old: MediaStreamTrack | null;
		let want: MicSettings;
		while (!stopped && (old = host.current()) && !sameSettings(used, (want = micSettings()))) await swap(old, want);
		running = false;
	};

	const unsubscribe = useAppStore.subscribe(() => void refresh());
	void refresh();
	return () => {
		stopped = true;
		unsubscribe();
	};
}
