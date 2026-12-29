import React, { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import ReactCrop, { centerCrop, convertToPixelCrop, makeAspectCrop, type Crop, type PixelCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import { IconCheck, IconRotateCw, IconZoomIn, IconZoomOut } from '@cove-suite/icons';

import { Button, Slider, IconButton } from '@cove-suite/ui';
import { ModalShell } from '@/components/modal-shell';
import { cropTransform, turnedSize } from '@/lib/image-crop';

interface ImageEditorProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	file: File | null;
	onSave: (blob: Blob, mime: string) => void;
	/** Null: any shape, and nothing is cropped unless a box is drawn. */
	aspectRatio?: number | null;
	circularCrop?: boolean;
	maxSizeMB?: number;
}

function centerAspectCrop(mediaWidth: number, mediaHeight: number, aspect: number): Crop {
	return centerCrop(
		makeAspectCrop(
			{
				unit: '%',
				width: 90,
			},
			aspect,
			mediaWidth,
			mediaHeight,
		),
		mediaWidth,
		mediaHeight,
	);
}

/**
 * Crop / zoom / rotate dialog for avatars and banners. Calls `onSave` with the
 * edited blob; SVGs that were not touched are passed through as vectors.
 *
 * @param file - Image chosen by the user; `null` clears the editor.
 * @param maxSizeMB - Larger files show an error instead of loading.
 */
export const ImageEditor: React.FC<ImageEditorProps> = ({
	open,
	onOpenChange,
	file,
	onSave,
	aspectRatio = 1,
	circularCrop = true,
	maxSizeMB = 5,
}) => {
	const { t } = useTranslation();
	const [imgSrc, setImgSrc] = useState<string>('');
	const [crop, setCrop] = useState<Crop>();
	const [completedCrop, setCompletedCrop] = useState<PixelCrop>();
	const [scale, setScale] = useState(1);
	const [rotate, setRotate] = useState(0);
	const [isSvg, setIsSvg] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const imgRef = useRef<HTMLImageElement | null>(null);
	const originalSrc = useRef('');

	useEffect(() => {
		if (!file) {
			// Resetting editor state when the source file is cleared; there is no render-time equivalent for the FileReader flow below.
			// eslint-disable-next-line react-hooks/set-state-in-effect
			setImgSrc('');
			setError(null);
			return;
		}

		if (file.size > maxSizeMB * 1024 * 1024) {
			setError(t('image_editor.too_large', { size: maxSizeMB }));
			return;
		}

		setError(null);
		setIsSvg(file.type === 'image/svg+xml' || file.name.endsWith('.svg'));
		setScale(1);
		setRotate(0);
		setCrop(undefined);
		setCompletedCrop(undefined);

		const reader = new FileReader();
		reader.addEventListener('load', () => {
			originalSrc.current = reader.result?.toString() || '';
			setImgSrc(originalSrc.current);
		});
		reader.readAsDataURL(file);
	}, [file, maxSizeMB, t]);

	function onImageLoad(e: React.SyntheticEvent<HTMLImageElement>) {
		const { width, height } = e.currentTarget;
		if (aspectRatio) setCrop(centerAspectCrop(width, height, aspectRatio));
	}

	/** Turns the picture itself, always from the original, so the crop box lies on what is shown. */
	const handleRotate = () => {
		const next = (rotate + 90) % 360;
		const original = new Image();
		original.onload = () => {
			const { width, height } = turnedSize(original.naturalWidth, original.naturalHeight, next);
			const canvas = document.createElement('canvas');
			canvas.width = width;
			canvas.height = height;
			const ctx = canvas.getContext('2d');
			if (!ctx) return;
			ctx.translate(width / 2, height / 2);
			ctx.rotate((next * Math.PI) / 180);
			ctx.drawImage(original, -original.naturalWidth / 2, -original.naturalHeight / 2);
			setRotate(next);
			setCrop(undefined);
			setCompletedCrop(undefined);
			setImgSrc(next === 0 ? originalSrc.current : canvas.toDataURL(file?.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.95));
		};
		original.src = originalSrc.current;
	};

	const handleApply = async () => {
		if (!file) return;

		// If SVG and user did not rotate or scale, we can keep the pure vector SVG
		if (isSvg && rotate === 0 && scale === 1 && !completedCrop) {
			onSave(file, 'image/svg+xml');
			onOpenChange(false);
			return;
		}

		const image = imgRef.current;
		if (!image) {
			if (file) onSave(file, file.type);
			onOpenChange(false);
			return;
		}

		const canvas = document.createElement('canvas');
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		const pixelCrop =
			crop && crop.width > 0 && crop.height > 0
				? convertToPixelCrop(crop, image.width, image.height)
				: { x: 0, y: 0, width: image.width, height: image.height };
		const out = cropTransform(pixelCrop, image, scale);
		canvas.width = out.width;
		canvas.height = out.height;
		ctx.imageSmoothingQuality = 'high';
		ctx.setTransform(out.scale, 0, 0, out.scale, out.x, out.y);
		ctx.drawImage(image, 0, 0, image.width, image.height);

		const outMime = isSvg ? 'image/png' : file.type || 'image/jpeg';
		canvas.toBlob(
			(blob) => {
				if (blob) {
					onSave(blob, outMime);
					onOpenChange(false);
				}
			},
			outMime,
			0.92,
		);
	};

	return (
		<ModalShell
			open={open}
			onOpenChange={onOpenChange}
			title={t('image_editor.title')}
			footer={
				<>
					<Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
						{t('common.cancel')}
					</Button>
					<Button type="button" onClick={handleApply} disabled={!!error || !imgSrc}>
						<IconCheck className="h-4 w-4" />
						{t('image_editor.apply')}
					</Button>
				</>
			}
		>
			{error ? (
				<div
					role="alert"
					className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
				>
					{error}
				</div>
			) : (
				<div className="flex flex-col items-center gap-4">
					{isSvg && (
						<div className="flex w-full flex-col gap-0.5 rounded-lg bg-background p-2.5 text-xs">
							<span className="text-foreground">{t('image_editor.svg_detected')}</span>
							<span className="text-muted-foreground">{t('image_editor.svg_hint')}</span>
						</div>
					)}

					<div className="relative flex max-h-[340px] max-w-full items-center justify-center overflow-hidden rounded-lg bg-background p-2">
						{imgSrc && (
							<ReactCrop
								crop={crop}
								onChange={(_, percentCrop) => setCrop(percentCrop)}
								onComplete={(c) => setCompletedCrop(c)}
								aspect={aspectRatio ?? undefined}
								circularCrop={circularCrop}
								className="max-h-[300px]"
							>
								<img
									ref={imgRef}
									src={imgSrc}
									alt={t('image_editor.preview_alt')}
									onLoad={onImageLoad}
									style={{
										transform: `scale(${scale})`,
										maxHeight: '300px',
										objectFit: 'contain',
									}}
									crossOrigin="anonymous"
								/>
							</ReactCrop>
						)}
					</div>

					<div className="flex w-full items-center gap-4">
						<div className="flex flex-1 items-center gap-2">
							<IconZoomOut className="h-4 w-4 shrink-0 text-muted-foreground" />
							<Slider
								min={0.5}
								max={3}
								step={0.1}
								value={[scale]}
								onValueChange={([v]) => setScale(v)}
								aria-label={t('image_editor.zoom')}
							/>
							<IconZoomIn className="h-4 w-4 shrink-0 text-muted-foreground" />
						</div>

						<IconButton label={t('image_editor.rotate')} onClick={handleRotate}>
							<IconRotateCw className="h-4 w-4" />
						</IconButton>
					</div>
				</div>
			)}
		</ModalShell>
	);
};
