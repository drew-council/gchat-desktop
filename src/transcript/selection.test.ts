import { describe, expect, test } from "bun:test";
import {
	applyMessageClick,
	computeHoverPreview,
	computeVisualStates,
	createSelection,
	selectAllMessages,
	selectToLatest,
} from "./selection";

const IDS = ["m1", "m2", "m3", "m4", "m5", "m6"];

describe("applyMessageClick", () => {
	test("extends downward and upward when clicking outside the current range", () => {
		let state = createSelection("m3");
		state = applyMessageClick(IDS, state, "m5");
		expect([...state.selectedIds].sort()).toEqual(["m3", "m4", "m5"]);

		state = applyMessageClick(IDS, state, "m1");
		expect([...state.selectedIds].sort()).toEqual([
			"m1",
			"m2",
			"m3",
			"m4",
			"m5",
		]);
	});

	test("toggles individual messages inside the current span", () => {
		let state = applyMessageClick(IDS, createSelection("m2"), "m5");
		// Exclude an interior message.
		state = applyMessageClick(IDS, state, "m3");
		expect([...state.selectedIds].sort()).toEqual(["m2", "m4", "m5"]);
		// Re-include it.
		state = applyMessageClick(IDS, state, "m3");
		expect([...state.selectedIds].sort()).toEqual(["m2", "m3", "m4", "m5"]);
		// Trim an endpoint.
		state = applyMessageClick(IDS, state, "m5");
		expect([...state.selectedIds].sort()).toEqual(["m2", "m3", "m4"]);
	});

	test("shift+click sets exact contiguous range from anchor", () => {
		let state = applyMessageClick(IDS, createSelection("m2"), "m6");
		state = applyMessageClick(IDS, state, "m4", { shiftKey: true });
		expect([...state.selectedIds].sort()).toEqual(["m2", "m3", "m4"]);
	});

	test("handles deselecting the last remaining message and picking a new start", () => {
		let state = createSelection("m3");
		state = applyMessageClick(IDS, state, "m3");
		expect(state.selectedIds.size).toBe(0);

		state = applyMessageClick(IDS, state, "m5");
		expect([...state.selectedIds]).toEqual(["m5"]);
		expect(state.anchorId).toBe("m5");
	});
});

describe("computeHoverPreview", () => {
	test("previews range extension and interior removal", () => {
		const state = createSelection("m2");
		const addPreview = computeHoverPreview(IDS, state, "m5");
		expect(addPreview?.kind).toBe("add");
		expect([...(addPreview?.affectedIds ?? [])].sort()).toEqual([
			"m3",
			"m4",
			"m5",
		]);
		expect(addPreview?.resultingCount).toBe(4);

		const rangeState = applyMessageClick(IDS, state, "m5");
		const removePreview = computeHoverPreview(IDS, rangeState, "m3");
		expect(removePreview?.kind).toBe("remove");
		expect([...(removePreview?.affectedIds ?? [])]).toEqual(["m3"]);
		expect(removePreview?.resultingCount).toBe(3);
	});
});

describe("selectToLatest and selectAllMessages", () => {
	test("selects from range start to newest message", () => {
		const state = selectToLatest(IDS, createSelection("m4"));
		expect([...state.selectedIds].sort()).toEqual(["m4", "m5", "m6"]);
	});

	test("selects all loaded messages", () => {
		const state = selectAllMessages(IDS);
		expect([...state.selectedIds]).toEqual(IDS);
	});
});

describe("computeVisualStates", () => {
	test("computes connected block positions and range edges even with gaps", () => {
		let state = applyMessageClick(IDS, createSelection("m2"), "m5");
		state = applyMessageClick(IDS, state, "m3"); // m2 selected, m3 gap, m4-m5 selected
		const visuals = computeVisualStates(IDS, state, undefined);

		expect(visuals.get("m1")?.selected).toBe(false);
		expect(visuals.get("m2")).toEqual({
			selected: true,
			preview: undefined,
			pos: "single",
			edge: "start",
		});
		expect(visuals.get("m3")?.selected).toBe(false);
		expect(visuals.get("m4")).toEqual({
			selected: true,
			preview: undefined,
			pos: "top",
			edge: undefined,
		});
		expect(visuals.get("m5")).toEqual({
			selected: true,
			preview: undefined,
			pos: "bottom",
			edge: "end",
		});
	});
});
