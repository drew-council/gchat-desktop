// Pure range-selection model for picking a block of messages to export.

export interface SelectionState {
	anchorId?: string;
	selectedIds: ReadonlySet<string>;
}

export interface HoverPreview {
	kind: "add" | "remove" | "range";
	/** Message IDs whose selection state would change if clicked. */
	affectedIds: ReadonlySet<string>;
	/** Resulting total selected count if clicked. */
	resultingCount: number;
}

export type BlockPosition = "single" | "top" | "middle" | "bottom";
export type RangeEdge = "start" | "end" | "both";

export interface MessageVisualState {
	selected: boolean;
	preview?: "add" | "remove";
	pos?: BlockPosition;
	edge?: RangeEdge;
}

export function createSelection(initialId: string): SelectionState {
	return {
		anchorId: initialId,
		selectedIds: new Set([initialId]),
	};
}

function indexMap(orderedIds: readonly string[]): Map<string, number> {
	const map = new Map<string, number>();
	for (let i = 0; i < orderedIds.length; i++) {
		const id = orderedIds[i];
		if (id !== undefined) map.set(id, i);
	}
	return map;
}

function selectedBounds(
	orderedIds: readonly string[],
	selectedIds: ReadonlySet<string>,
): { min: number; max: number } | undefined {
	let min = Number.POSITIVE_INFINITY;
	let max = -1;
	for (let i = 0; i < orderedIds.length; i++) {
		const id = orderedIds[i];
		if (id !== undefined && selectedIds.has(id)) {
			if (i < min) min = i;
			if (i > max) max = i;
		}
	}
	return max >= 0 ? { min, max } : undefined;
}

function sliceRange(
	orderedIds: readonly string[],
	a: number,
	b: number,
): string[] {
	const start = Math.min(a, b);
	const end = Math.max(a, b);
	return orderedIds.slice(start, end + 1);
}

/**
 * Applies a click on `clickedId`:
 * - Shift+Click selects the contiguous range from `anchorId` to `clickedId`.
 * - Clicking outside the current selected span extends the span to include it.
 * - Clicking inside the current span toggles that individual message.
 */
export function applyMessageClick(
	orderedIds: readonly string[],
	state: SelectionState,
	clickedId: string,
	options: { shiftKey?: boolean } = {},
): SelectionState {
	const indices = indexMap(orderedIds);
	const clickedIdx = indices.get(clickedId);
	if (clickedIdx === undefined) return state;

	if (options.shiftKey && state.anchorId) {
		const anchorIdx = indices.get(state.anchorId);
		if (anchorIdx !== undefined) {
			return {
				anchorId: state.anchorId,
				selectedIds: new Set(sliceRange(orderedIds, anchorIdx, clickedIdx)),
			};
		}
	}

	const bounds = selectedBounds(orderedIds, state.selectedIds);
	if (!bounds) {
		return createSelection(clickedId);
	}

	const next = new Set(state.selectedIds);
	if (clickedIdx < bounds.min) {
		for (const id of sliceRange(orderedIds, clickedIdx, bounds.min)) {
			next.add(id);
		}
		return { anchorId: state.anchorId ?? clickedId, selectedIds: next };
	}

	if (clickedIdx > bounds.max) {
		for (const id of sliceRange(orderedIds, bounds.max, clickedIdx)) {
			next.add(id);
		}
		return { anchorId: state.anchorId ?? clickedId, selectedIds: next };
	}

	// Inside the current span: toggle just this message.
	if (next.has(clickedId)) next.delete(clickedId);
	else next.add(clickedId);

	return {
		anchorId: next.size === 0 ? undefined : (state.anchorId ?? clickedId),
		selectedIds: next,
	};
}

/** Computes what clicking `hoveredId` would change, for live visual preview. */
export function computeHoverPreview(
	orderedIds: readonly string[],
	state: SelectionState,
	hoveredId: string | undefined,
	options: { shiftKey?: boolean } = {},
): HoverPreview | undefined {
	if (!hoveredId) return undefined;
	const indices = indexMap(orderedIds);
	const hoveredIdx = indices.get(hoveredId);
	if (hoveredIdx === undefined) return undefined;

	const next = applyMessageClick(orderedIds, state, hoveredId, options);
	const added = new Set<string>();
	const removed = new Set<string>();

	for (const id of next.selectedIds) {
		if (!state.selectedIds.has(id)) added.add(id);
	}
	for (const id of state.selectedIds) {
		if (!next.selectedIds.has(id)) removed.add(id);
	}

	if (added.size === 0 && removed.size === 0) return undefined;

	if (added.size > 0 && removed.size === 0) {
		return {
			kind: "add",
			affectedIds: added,
			resultingCount: next.selectedIds.size,
		};
	}
	if (removed.size > 0 && added.size === 0) {
		return {
			kind: "remove",
			affectedIds: removed,
			resultingCount: next.selectedIds.size,
		};
	}
	return {
		kind: "range",
		affectedIds: added.size > 0 ? added : removed,
		resultingCount: next.selectedIds.size,
	};
}

/** Extends the selection down to the newest message in `orderedIds`. */
export function selectToLatest(
	orderedIds: readonly string[],
	state: SelectionState,
): SelectionState {
	if (orderedIds.length === 0) return state;
	const bounds = selectedBounds(orderedIds, state.selectedIds);
	const startIdx = bounds ? bounds.min : 0;
	const next = new Set(state.selectedIds);
	for (const id of sliceRange(orderedIds, startIdx, orderedIds.length - 1)) {
		next.add(id);
	}
	return {
		anchorId: state.anchorId ?? orderedIds[startIdx],
		selectedIds: next,
	};
}

/** Selects every loaded message in `orderedIds`. */
export function selectAllMessages(
	orderedIds: readonly string[],
): SelectionState {
	return {
		anchorId: orderedIds[0],
		selectedIds: new Set(orderedIds),
	};
}

/** Computes per-message visual highlight flags for connected block rendering. */
export function computeVisualStates(
	orderedIds: readonly string[],
	state: SelectionState,
	preview: HoverPreview | undefined,
): Map<string, MessageVisualState> {
	const result = new Map<string, MessageVisualState>();
	const bounds = selectedBounds(orderedIds, state.selectedIds);

	for (let i = 0; i < orderedIds.length; i++) {
		const id = orderedIds[i];
		if (id === undefined) continue;
		const selected = state.selectedIds.has(id);
		const prevSelected =
			i > 0 && state.selectedIds.has(orderedIds[i - 1] ?? "");
		const nextSelected =
			i < orderedIds.length - 1 &&
			state.selectedIds.has(orderedIds[i + 1] ?? "");

		let pos: BlockPosition | undefined;
		if (selected) {
			if (!prevSelected && !nextSelected) pos = "single";
			else if (!prevSelected && nextSelected) pos = "top";
			else if (prevSelected && !nextSelected) pos = "bottom";
			else pos = "middle";
		}

		let edge: RangeEdge | undefined;
		if (selected && bounds) {
			if (i === bounds.min && i === bounds.max) edge = "both";
			else if (i === bounds.min) edge = "start";
			else if (i === bounds.max) edge = "end";
		}

		let previewKind: "add" | "remove" | undefined;
		if (preview?.affectedIds.has(id)) {
			previewKind = preview.kind === "remove" ? "remove" : "add";
		}

		result.set(id, { selected, preview: previewKind, pos, edge });
	}
	return result;
}
