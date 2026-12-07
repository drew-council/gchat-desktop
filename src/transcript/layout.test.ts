import { describe, expect, test } from "bun:test";
import { computeTranscriptLayout } from "./layout";

const VIEWPORT = { width: 1600, height: 900 };
const FULL_PANE = {
	left: 250,
	top: 120,
	right: 1542,
	bottom: 862,
	width: 1292,
	height: 742,
};

describe("computeTranscriptLayout", () => {
	test("centers compact dock over full pane when preview is closed", () => {
		const layout = computeTranscriptLayout(FULL_PANE, VIEWPORT, false);
		expect(layout.preview).toBeUndefined();
		expect(layout.contentRightInset).toBe(0);
		expect(layout.dock.width).toBe(620);
		expect(layout.dock.left).toBe(250 + (1292 - 620) / 2);
	});

	test("docks preview side-by-side on wide panes without overlapping messages", () => {
		const layout = computeTranscriptLayout(FULL_PANE, VIEWPORT, true);
		expect(layout.preview?.mode).toBe("side");
		expect(layout.contentRightInset).toBeGreaterThan(400);
		expect(layout.dock.left + layout.dock.width).toBeLessThan(
			layout.preview!.left,
		);
		expect(layout.preview?.top).toBe(128);
	});

	test("falls back to stacked preview on narrow viewports", () => {
		const narrow = {
			left: 16,
			top: 80,
			right: 700,
			bottom: 800,
			width: 684,
			height: 720,
		};
		const layout = computeTranscriptLayout(
			narrow,
			{ width: 720, height: 820 },
			true,
		);
		expect(layout.preview?.mode).toBe("stacked");
		expect(layout.contentRightInset).toBe(0);
		expect(layout.preview?.bottom).toBeGreaterThan(layout.dock.bottom);
	});
});
