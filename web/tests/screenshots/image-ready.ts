import { expect, type Locator } from '@playwright/test';

export async function expectImageReady(image: Locator, naturalWidth?: number) {
	if (naturalWidth === undefined) {
		await expect
			.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
			.toBeGreaterThan(0);
	} else {
		await expect(image).toHaveJSProperty('naturalWidth', naturalWidth);
	}
	await image.evaluate((element: HTMLImageElement) => element.decode());
}

export async function expectRobohashReady(canvas: Locator) {
	// renderCat paints all decoded parts synchronously. A blank canvas is not a ready avatar.
	await expect
		.poll(() =>
			canvas.evaluate((element: HTMLCanvasElement) => {
				const pixels = element
					.getContext('2d')!
					.getImageData(0, 0, element.width, element.height).data;
				return pixels.some((value, index) => index % 4 === 3 && value > 0);
			})
		)
		.toBe(true);
}
