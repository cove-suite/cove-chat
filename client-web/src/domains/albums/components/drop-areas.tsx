import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconFile, IconImage } from '@cove-suite/icons';
import { useTranslation } from 'react-i18next';

import { zoneUnder, type DropZone } from '@/domains/messages/hooks/use-file-drop';
import { animate, reducedMotion } from '@/lib/motion/animate';
import { MOTION } from '@/lib/motion/values';
import { cn } from '@/lib/utils';

import { noteDrop } from '../fly';

export interface DropAreasProps {
	/** `image`: everything dragged is a picture or a video. */
	kind: 'image' | 'file';
}

/** Where the areas go: the open chat below its header, or the whole window when there is no such column. */
function chatRect() {
	const column = document.querySelector('[data-chat-column]');
	if (!column) return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
	const box = column.getBoundingClientRect();
	const top = column.querySelector('[data-chat-header]')?.getBoundingClientRect().bottom ?? box.top;
	return { left: box.left, top, width: box.width, height: box.bottom - top };
}

/** Shown while files are dragged over the window. It catches nothing itself: the window's listener reads where they were let go. */
export function DropAreas({ kind }: DropAreasProps) {
	const { t } = useTranslation();
	const [rect, setRect] = useState(chatRect);
	const [hot, setHot] = useState<DropZone | null>(null);
	const root = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const move = (e: DragEvent) => setHot(zoneUnder(e.clientX, e.clientY));
		const resize = () => setRect(chatRect());
		const drop = (e: DragEvent) => noteDrop(e.clientX, e.clientY);
		window.addEventListener('drop', drop, true);
		window.addEventListener('dragover', move);
		window.addEventListener('resize', resize);
		return () => {
			window.removeEventListener('drop', drop, true);
			window.removeEventListener('dragover', move);
			window.removeEventListener('resize', resize);
		};
	}, []);

	useLayoutEffect(() => {
		const el = root.current;
		if (!el) return;
		animate(el, [{ opacity: 0 }, { opacity: 1 }], MOTION.fast, 'ease-out');
		el.querySelectorAll('[data-drop-zone]').forEach((zone, i) => {
			animate(zone, [{ opacity: 0, transform: 'translateY(18px) scale(.97)' }, { opacity: 1, transform: 'none' }], 280, MOTION.out, i * 50);
		});
		// The messages step back a little while something is held over them.
		const feed = document.querySelector<HTMLElement>('#messages-feed');
		if (feed && !reducedMotion()) {
			feed.style.transition = `transform ${MOTION.medium}ms ${MOTION.out}`;
			feed.style.transform = 'scale(.98)';
		}
		return () => {
			if (feed) feed.style.transform = '';
		};
	}, []);

	return createPortal(
		<div ref={root} role="presentation" data-testid="drop-areas" className="pointer-events-none fixed z-[90] flex flex-col gap-3 bg-background/85 p-4" style={rect}>
			{kind === 'image' ? (
				<>
					<Area zone="media" hot={hot === 'media'} icon={<IconImage size={24} />} title={t('albums.as_photos')} hint={t('albums.as_photos_hint')} />
					<Area zone="doc" hot={hot === 'doc'} icon={<IconFile size={24} />} title={t('albums.as_files')} hint={t('albums.as_files_hint')} />
				</>
			) : (
				<Area zone="all" hot={hot === 'all'} icon={<IconFile size={24} />} title={t('albums.send_files')} />
			)}
		</div>,
		document.body,
	);
}

const FAN = ['rotate(-16deg) translate(-14px, 2px)', 'rotate(16deg) translate(14px, 2px)', 'rotate(0deg) translate(0, -5px)'];

function Area({ zone, hot, icon, title, hint }: { zone: DropZone; hot: boolean; icon: ReactNode; title: string; hint?: string }) {
	return (
		<div data-drop-zone={zone} data-hot={hot || undefined} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[14px] bg-card">
			<svg aria-hidden="true" width="100%" height="100%" className="absolute inset-0">
				<rect
					x="1.5"
					y="1.5"
					rx="13"
					style={{ width: 'calc(100% - 3px)', height: 'calc(100% - 3px)' }}
					fill="none"
					strokeWidth="1.5"
					strokeDasharray="7 6"
					className={cn(hot ? 'stroke-link motion-safe:animate-[album-march_900ms_linear_infinite]' : 'stroke-input')}
				/>
			</svg>
			<style>{'@keyframes album-march{to{stroke-dashoffset:-26}}'}</style>
			<div className={cn('absolute inset-0 bg-primary transition-opacity duration-[180ms]', hot ? 'opacity-20' : 'opacity-0')} />
			<div className="relative flex flex-col items-center gap-3 px-4 text-center">
				<div aria-hidden="true" className="relative h-[72px] w-[120px]">
					{FAN.map((turn, i) => (
						<span
							key={turn}
							className="absolute start-[34px] top-2 flex h-[58px] w-[52px] origin-[50%_120%] items-center justify-center rounded-lg border-[1.5px] border-input bg-secondary text-link transition-transform motion-reduce:!transform-none"
							style={{ transform: hot ? turn : 'none', transitionDuration: hot ? '320ms' : `${MOTION.fast}ms`, transitionTimingFunction: hot ? MOTION.pop : MOTION.out }}
						>
							{i === 2 && icon}
						</span>
					))}
				</div>
				<div>
					<div className="text-[17px] font-semibold leading-6 text-foreground">{title}</div>
					{hint && <div className="text-sm leading-5 text-muted-foreground">{hint}</div>}
				</div>
			</div>
		</div>
	);
}
