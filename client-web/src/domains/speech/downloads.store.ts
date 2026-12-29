import { create } from 'zustand';

import { downloadFile } from './download';
import { SpeechError } from './errors';
import { HELPERS, modelById, type ModelFile } from './manifest';
import { hasFile, removeFile, removeHelpers, storedModels } from './storage';

export interface Progress {
	loaded: number;
	total: number;
}

interface Downloads {
	/** Models on this device. */
	stored: ReadonlySet<string>;
	/** Downloads under way, by model id or 'helpers'. */
	running: Record<string, Progress>;
	/** The last download of this id that did not finish. */
	failed: Record<string, SpeechError['problem']>;
}

export const useDownloads = create<Downloads>()(() => ({ stored: new Set(), running: {}, failed: {} }));

const jobs = new Map<string, { done: Promise<void>; abort: AbortController }>();

export async function refreshStored(): Promise<ReadonlySet<string>> {
	const stored = new Set(await storedModels());
	useDownloads.setState({ stored });
	return stored;
}

const without = <T>(map: Record<string, T>, key: string) => Object.fromEntries(Object.entries(map).filter(([k]) => k !== key));

/** Downloads the files not yet here as one item. A second caller joins the download under way. */
function start(id: string, files: ModelFile[]): Promise<void> {
	const current = jobs.get(id);
	if (current) return current.done;
	const abort = new AbortController();
	const run = async () => {
		const missing: ModelFile[] = [];
		for (const f of files) if (!(await hasFile(f))) missing.push(f);
		if (!missing.length) return;
		const total = missing.reduce((sum, f) => sum + f.size, 0);
		const show = (loaded: number) => useDownloads.setState((s) => ({ running: { ...s.running, [id]: { loaded, total } } }));
		useDownloads.setState((s) => ({ failed: without(s.failed, id) }));
		show(0);
		let before = 0;
		let shown = 0;
		for (const f of missing) {
			await downloadFile(f, abort.signal, (n) => {
				// A few hundred updates are plenty for a bar.
				if (before + n - shown < total / 200 && n !== f.size) return;
				shown = before + n;
				show(shown);
			});
			before += f.size;
		}
	};
	const done = run()
		.catch((err: unknown) => {
			const problem = err instanceof SpeechError ? err.problem : 'failed';
			useDownloads.setState((s) => ({ failed: { ...s.failed, [id]: problem } }));
			throw new SpeechError(problem, err);
		})
		.finally(() => {
			jobs.delete(id);
			useDownloads.setState((s) => ({ running: without(s.running, id) }));
		});
	jobs.set(id, { done, abort });
	return done;
}

/** The files every language needs. [find] adds the language finder. */
export async function ensureHelpers(find: boolean): Promise<void> {
	const files = helperFiles(find);
	await start('helpers', files);
	// The download joined may have been one without the language finder.
	if (!(await hasHelpers(find))) await start('helpers', files);
}

const helperFiles = (find: boolean) => (find ? [HELPERS.lid, HELPERS.vad, HELPERS.para] : [HELPERS.vad, HELPERS.para]);

export async function hasHelpers(find: boolean): Promise<boolean> {
	for (const f of helperFiles(find)) if (!(await hasFile(f))) return false;
	return true;
}

export async function downloadModel(id: string): Promise<void> {
	const model = modelById(id);
	if (!model) return;
	await start(id, [model]);
	await refreshStored();
}

export function stopDownload(id: string): void {
	jobs.get(id)?.abort.abort();
}

export async function removeModel(id: string): Promise<void> {
	const model = modelById(id);
	if (!model) return;
	await removeFile(model);
	// The small files go with the last language.
	if (!(await refreshStored()).size) await removeHelpers();
}
