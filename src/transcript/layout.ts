// Computes non-overlapping bounds for the floating dock and live preview panel
// across both full-width and narrow/split viewports.

export interface RectLike {
	left: number;
	top: number;
	right: number;
	bottom: number;
	width: number;
	height: number;
}

export interface DockBounds {
	left: number;
	width: number;
	bottom: number;
}

export interface PreviewBounds {
	mode: "side" | "stacked";
	left: number;
	top?: number;
	bottom: number;
	width: number;
	maxHeight?: number;
}

export interface TranscriptLayout {
	dock: DockBounds;
	preview?: PreviewBounds;
	/** Right margin applied to the message scroll area when side preview is open. */
	contentRightInset: number;
}

/** Minimum active pane width required to dock the preview side-by-side. */
const SIDE_PREVIEW_MIN_WIDTH = 900;
const EDGE_MARGIN = 12;
const SIDE_GAP = 14;

export function computeTranscriptLayout(
	paneRect: RectLike,
	viewport: { width: number; height: number },
	previewOpen: boolean,
): TranscriptLayout {
	const paneLeft = Math.max(8, paneRect.left);
	const paneRight = Math.min(viewport.width - 8, paneRect.right);
	const paneTop = Math.max(8, paneRect.top);
	const paneBottom = Math.min(viewport.height - 8, paneRect.bottom);
	const paneWidth = Math.max(320, paneRight - paneLeft);
	const bottom = Math.round(Math.max(16, viewport.height - paneBottom + 16));

	if (previewOpen && paneWidth >= SIDE_PREVIEW_MIN_WIDTH) {
		const previewWidth = Math.round(
			Math.min(460, Math.max(360, paneWidth * 0.36)),
		);
		const contentRightInset = previewWidth + SIDE_GAP + EDGE_MARGIN;
		const contentWidth = Math.max(340, paneWidth - contentRightInset);
		const dockWidth = Math.round(
			Math.min(600, Math.max(320, contentWidth - 24)),
		);
		const dockLeft = Math.round(paneLeft + (contentWidth - dockWidth) / 2);

		return {
			dock: { left: dockLeft, width: dockWidth, bottom },
			preview: {
				mode: "side",
				left: Math.round(paneRight - EDGE_MARGIN - previewWidth),
				top: Math.round(paneTop + 8),
				bottom,
				width: previewWidth,
			},
			contentRightInset,
		};
	}

	const dockWidth = Math.round(Math.min(620, Math.max(300, paneWidth - 24)));
	const dockLeft = Math.round(
		Math.max(
			EDGE_MARGIN,
			Math.min(
				viewport.width - dockWidth - EDGE_MARGIN,
				paneLeft + (paneWidth - dockWidth) / 2,
			),
		),
	);

	if (!previewOpen) {
		return {
			dock: { left: dockLeft, width: dockWidth, bottom },
			contentRightInset: 0,
		};
	}

	// Narrow window fallback: stack preview cleanly above the compact dock.
	const availableHeight = Math.max(200, paneBottom - paneTop - 90);
	return {
		dock: { left: dockLeft, width: dockWidth, bottom },
		preview: {
			mode: "stacked",
			left: dockLeft,
			bottom: bottom + 58,
			width: dockWidth,
			maxHeight: Math.round(Math.min(380, availableHeight * 0.55)),
		},
		contentRightInset: 0,
	};
}
