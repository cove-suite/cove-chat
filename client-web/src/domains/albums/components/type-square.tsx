import type { ReactNode } from 'react';

import { badgeClass, badgeLabel, fileKind } from '@/domains/uploads/utils/file-kind';
import { cn } from '@/lib/utils';

/** The 40px type icon of a file row: the extension on the colour of its kind, or whatever is put in it. */
export function TypeSquare({ name, mime, children }: { name: string; mime: string; children?: ReactNode }) {
	const kind = fileKind(name, mime);
	return (
		<span aria-hidden="true" className={cn('relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[9px] text-[11px] font-bold', badgeClass(kind))}>
			{children ?? badgeLabel(name, kind)}
		</span>
	);
}
