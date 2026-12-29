/** The size of a picture after turning it by a multiple of 90 degrees. */
export function turnedSize(width: number, height: number, degrees: number) {
	return degrees % 180 === 0 ? { width, height } : { width: height, height: width };
}

interface Shown {
	width: number;
	height: number;
	naturalWidth: number;
	naturalHeight: number;
}

/** Short side of the smallest picture saved. */
const MIN_SIDE = 100;

/**
 * Size of the saved picture and where the shown picture (drawn at its shown size) goes in it, so the result is
 * exactly what the crop box holds. `zoom` grows the picture from its centre, like the preview.
 */
export function cropTransform(crop: { x: number; y: number; width: number; height: number }, image: Shown, zoom: number) {
	const density = image.naturalWidth / image.width;
	const k = Math.max(density, MIN_SIDE / Math.min(crop.width, crop.height));
	return {
		width: Math.round(crop.width * k),
		height: Math.round(crop.height * k),
		scale: k * zoom,
		x: k * ((image.width / 2) * (1 - zoom) - crop.x),
		y: k * ((image.height / 2) * (1 - zoom) - crop.y),
	};
}
