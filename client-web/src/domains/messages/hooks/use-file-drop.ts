import { useEffect, useRef, useState } from 'react';

import { classifyDrop, dragHasFiles, type DropKind } from '@/domains/uploads/utils/drop-routing';

/** One of the areas shown while files are dragged over the window. */
export type DropZone = 'media' | 'doc' | 'all';

/** The area at this point of the window, if any. */
export function zoneUnder(x: number, y: number): DropZone | null {
	for (const el of document.querySelectorAll<HTMLElement>('[data-drop-zone]')) {
		const r = el.getBoundingClientRect();
		if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return el.dataset.dropZone as DropZone;
	}
	return null;
}

/** True when the event happened inside a drop zone of its own (a dialog's image card), which handles the drop itself. */
function inOwnZone(e: Event): boolean {
	return e.target instanceof Element && e.target.closest('[data-upload-zone]') !== null;
}

/** Another dialog is open: files are not meant for the chat behind it. A popover is a dialog by role only. */
const behindDialog = () =>
	[...document.querySelectorAll('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')].some(
		(el) => !el.closest('[data-radix-popper-content-wrapper]'),
	);

/**
 * Window-wide drag-and-drop for files. `isDragging` shows the drop areas and `kind` says which ones (`image`: all of
 * them are pictures or videos); dropped files are handed to `onFiles`, with whether they were let go on "as files".
 * Drags of text or links are ignored.
 *
 * @param onFiles - Called with the dropped files.
 */
export function useFileDrop(onFiles: (files: File[], asDocument: boolean) => void) {
	const [isDragging, setIsDragging] = useState(false);
	const [kind, setKind] = useState<DropKind>('file');
	// dragover fires every few milliseconds. Mirror the state in a ref and set it only on change, so a long drag
	// re-renders the chat once, not on every event.
	const seen = useRef({ dragging: false, kind: 'file' as DropKind });

	useEffect(() => {
		const onDragOver = (e: DragEvent) => {
			if (!dragHasFiles(e.dataTransfer?.types) || inOwnZone(e)) return;
			// Also behind a dialog, so that the browser does not open the file.
			e.preventDefault();
			if (behindDialog()) return;
			const cur = seen.current;
			if (e.dataTransfer?.items && e.dataTransfer.items.length) {
				const nextKind = classifyDrop(Array.from(e.dataTransfer.items));
				if (nextKind !== cur.kind) {
					cur.kind = nextKind;
					setKind(nextKind);
				}
			}
			if (!cur.dragging) {
				cur.dragging = true;
				setIsDragging(true);
			}
		};
		// relatedTarget is null only when the pointer leaves the window itself.
		const onDragLeave = (e: DragEvent) => {
			if (e.relatedTarget === null) {
				seen.current.dragging = false;
				setIsDragging(false);
			}
		};
		const onDrop = (e: DragEvent) => {
			if (inOwnZone(e)) return;
			e.preventDefault();
			seen.current.dragging = false;
			setIsDragging(false);
			if (behindDialog() || !e.dataTransfer?.files?.length) return;
			// Let go outside every area: the first one, which sends pictures as pictures.
			onFiles(Array.from(e.dataTransfer.files), zoneUnder(e.clientX, e.clientY) === 'doc');
		};

		window.addEventListener('dragover', onDragOver);
		window.addEventListener('dragleave', onDragLeave);
		window.addEventListener('drop', onDrop);
		return () => {
			window.removeEventListener('dragover', onDragOver);
			window.removeEventListener('dragleave', onDragLeave);
			window.removeEventListener('drop', onDrop);
		};
	}, [onFiles]);

	return { isDragging, kind };
}
