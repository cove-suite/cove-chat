import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { useAppStore } from '@/store/app.slice';
import { useVoiceStore } from '@/store/voiceStore';
import { followMicrophone, micSettings, openMicrophone, startMicrophone, startRtcMicrophone, type MicHost, type RtcMicOwner } from './live-microphone';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

interface FakeTrack {
	enabled: boolean;
	stopped: boolean;
	stop: () => void;
	getSettings: () => Record<string, unknown>;
}

/** A device that reports the processing it was asked for, unless `sticky` overrides it. */
let sticky: Record<string, unknown> | null;
let opened: FakeTrack[];
const getUserMedia = vi.fn<(c: { audio: MediaTrackConstraints }) => Promise<unknown>>();

function capture(audio: MediaTrackConstraints) {
	const settings = { deviceId: 'mic', ...audio, ...sticky } as Record<string, unknown>;
	const track: FakeTrack = { enabled: true, stopped: false, stop: () => (track.stopped = true), getSettings: () => settings };
	opened.push(track);
	return { getAudioTracks: () => [track] };
}

function fakeHost(first: FakeTrack) {
	let current: FakeTrack | null = first;
	const host = {
		current: () => current as unknown as MediaStreamTrack | null,
		replace: vi.fn((track: MediaStreamTrack) => {
			current = track as unknown as FakeTrack;
		}),
		tag: 'RTC' as const,
		session: () => 1,
		add: vi.fn(),
		drop: vi.fn(() => void (current = null)),
	} satisfies MicHost;
	return { host, track: () => current };
}

const live = () => opened.filter((t) => !t.stopped);
const settle = () => new Promise((r) => setTimeout(r, 0));

async function start() {
	const used = micSettings();
	const first = (await openMicrophone(used)) as unknown as FakeTrack;
	const call = fakeHost(first);
	const stop = followMicrophone(call.host, used);
	return { ...call, first, stop };
}

beforeEach(() => {
	sticky = null;
	opened = [];
	useAppStore.setState({ preferredMicId: 'default', echoCancellation: true, noiseSuppression: true, autoGainControl: true });
	useVoiceStore.setState({ isMuted: false });
	getUserMedia.mockReset();
	vi.mocked(toast.error).mockClear();
	getUserMedia.mockImplementation(async (c) => capture(c.audio));
	vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
});

describe('microphone constraints', () => {
	it('follow the voice settings and the chosen device', async () => {
		await openMicrophone(micSettings(), { channelCount: 1 });
		expect(getUserMedia).toHaveBeenLastCalledWith({
			audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
		});
		useAppStore.setState({ preferredMicId: 'usb', noiseSuppression: false, autoGainControl: false });
		await openMicrophone(micSettings());
		expect(getUserMedia).toHaveBeenLastCalledWith({
			audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false, deviceId: { exact: 'usb' } },
		});
	});
});

describe('followMicrophone', () => {
	it('switches during a call, keeps the mute state and stops the old track', async () => {
		const { host, track, first, stop } = await start();
		useVoiceStore.setState({ isMuted: true });
		useAppStore.getState().setAudioProcessing({ noiseSuppression: false });
		await settle();
		expect(host.replace).toHaveBeenCalledTimes(1);
		expect(first.stopped).toBe(true);
		expect(track()!.enabled).toBe(false);
		expect(track()!.getSettings().noiseSuppression).toBe(false);
		expect(live()).toHaveLength(1);
		stop();
	});

	it('keeps the old track when the new one cannot be opened', async () => {
		const { host, track, first, stop } = await start();
		getUserMedia.mockRejectedValue(new Error('busy'));
		useAppStore.getState().setPreferredMicId('usb');
		await settle();
		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(host.replace).not.toHaveBeenCalled();
		expect(track()).toBe(first);
		expect(first.stopped).toBe(false);
		stop();
	});

	it('leaves one microphone open after quick changes, with the last settings', async () => {
		const { track, stop } = await start();
		const s = useAppStore.getState();
		s.setAudioProcessing({ noiseSuppression: false });
		s.setAudioProcessing({ echoCancellation: false });
		s.setAudioProcessing({ autoGainControl: false });
		s.setAudioProcessing({ noiseSuppression: true });
		await settle();
		expect(live()).toEqual([track()]);
		expect(track()!.getSettings()).toMatchObject({ echoCancellation: false, noiseSuppression: true, autoGainControl: false });
		stop();
	});

	it('releases the device first when the browser keeps the old processing', async () => {
		const { track, first, stop } = await start();
		getUserMedia.mockImplementation(async (c) => {
			sticky = first.stopped ? null : { noiseSuppression: true };
			return capture(c.audio);
		});
		useAppStore.getState().setAudioProcessing({ noiseSuppression: false });
		await settle();
		expect(track()!.getSettings().noiseSuppression).toBe(false);
		expect(live()).toEqual([track()]);
		stop();
	});

	it('closes a device that opens after the call ended', async () => {
		const { host, first, stop } = await start();
		useAppStore.getState().setAudioProcessing({ noiseSuppression: false });
		stop();
		first.stop();
		await settle();
		expect(host.replace).not.toHaveBeenCalled();
		expect(live()).toHaveLength(0);
	});
});

describe('startMicrophone', () => {
	it('closes a device that opens for a call that is over', async () => {
		let session = 1;
		const add = vi.fn();
		const host: MicHost = { tag: 'UDP', session: () => session, current: () => null, add, replace: vi.fn(), drop: vi.fn() };
		const starting = startMicrophone(host, false);
		session = 2;
		expect(await starting).toBeNull();
		expect(add).not.toHaveBeenCalled();
		expect(live()).toHaveLength(0);
	});
});

describe('startRtcMicrophone', () => {
	it('replaces the sent track on the sender, and keeps it when the sender refuses', async () => {
		const sender = { replaceTrack: vi.fn(async () => {}) };
		const owner: RtcMicOwner = {
			publishPC: { addTrack: () => sender } as unknown as RTCPeerConnection,
			localAudioTrack: null,
			localAudioSender: null,
			localAnalyser: null,
			setupLocalAnalyser: vi.fn(),
			createLocalStream: () => ({}) as MediaStream,
			renegotiatePublish: vi.fn(async () => {}),
		};
		const stop = await startRtcMicrophone(owner, true);
		const first = owner.localAudioTrack as unknown as FakeTrack;
		expect(first.enabled).toBe(false);

		useAppStore.getState().setAudioProcessing({ autoGainControl: false });
		await settle();
		const second = owner.localAudioTrack as unknown as FakeTrack;
		expect(sender.replaceTrack).toHaveBeenLastCalledWith(second);
		expect(owner.setupLocalAnalyser).toHaveBeenLastCalledWith(second);
		expect(live()).toEqual([second]);

		sender.replaceTrack.mockRejectedValueOnce(new Error('closed'));
		useAppStore.getState().setAudioProcessing({ autoGainControl: true });
		await settle();
		expect(owner.localAudioTrack).toBe(second);
		expect(live()).toEqual([second]);
		expect(toast.error).toHaveBeenCalledTimes(1);
		stop!();
	});
});
