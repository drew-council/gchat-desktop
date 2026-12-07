import { describe, expect, test } from "bun:test";
import {
	DEFAULT_FORMAT_OPTIONS,
	formatTranscript,
	summarizeSelection,
	type TranscriptMessage,
} from "./format";

const baseTime = new Date("2026-12-07T10:30:00").getTime();
const min = 60 * 1000;

describe("formatTranscript", () => {
	test("returns empty string for empty selection", () => {
		expect(formatTranscript([])).toBe("");
	});

	test("formats a grouped single-day thread transcript with header", () => {
		const messages: TranscriptMessage[] = [
			{
				id: "1",
				sender: "Meghana Bhat",
				timestamp: baseTime,
				text: "Did you see the retry issue?",
			},
			{
				id: "2",
				sender: "Drew Council",
				timestamp: baseTime + 2 * min,
				text: "Yep, filed an issue for `retry_policy`",
			},
			{
				id: "3",
				sender: "Drew Council",
				timestamp: baseTime + 3 * min,
				text: "https://github.com/example/repo/issues/1",
			},
			{
				id: "4",
				sender: "Drew Council",
				timestamp: baseTime + 12 * min,
				text: "Just pushed a fix!",
			},
		];

		const output = formatTranscript(
			messages,
			{ title: "Meghana Bhat", isThread: true },
			DEFAULT_FORMAT_OPTIONS,
		);

		expect(output).toContain("# Meghana Bhat (Thread)");
		expect(output).toContain("4 messages");
		// Consecutive messages within 5 minutes share one sender header.
		expect(output).toContain(
			"**Drew Council** (10:32 AM):\nYep, filed an issue for `retry_policy`\nhttps://github.com/example/repo/issues/1",
		);
		// Gap >= 5 minutes starts a new timestamped block.
		expect(output).toContain(
			"**Drew Council** (10:42 AM):\nJust pushed a fix!",
		);
	});

	test("inserts day dividers across multi-day conversations", () => {
		const day1 = new Date("2026-11-27T13:58:00").getTime();
		const day2 = new Date("2026-12-07T10:30:00").getTime();
		const output = formatTranscript(
			[
				{ id: "1", sender: "Alice", timestamp: day1, text: "First day" },
				{ id: "2", sender: "Alice", timestamp: day2, text: "Second day" },
			],
			{ title: "Engineering" },
		);

		expect(output).toContain("--- Nov 27, 2026 ---");
		expect(output).toContain("--- Dec 7, 2026 ---");
		expect(output).toContain("Nov 27 – Dec 7, 2026 · 2 messages");
	});

	test("formats quoted replies, attachments, and reactions with reactors", () => {
		const messages: TranscriptMessage[] = [
			{
				id: "1",
				sender: "Drew Council",
				timestamp: baseTime,
				quote: { sender: "Meghana Bhat", text: "Line one\nLine two" },
				text: "Good catch",
				attachments: ["Image: chart.png"],
				reactions: [
					{ emoji: "💜", count: 1, reactors: ["Meghana Bhat"] },
					{
						emoji: "👍",
						count: 4,
						reactors: ["Drew Council", "Alice Smith"],
					},
				],
			},
		];

		const withReactions = formatTranscript(
			messages,
			{},
			{
				...DEFAULT_FORMAT_OPTIONS,
				includeHeader: false,
				includeTimestamps: false,
			},
		);
		expect(withReactions).toBe(
			"**Drew Council**:\n> **Meghana Bhat:** Line one\n> Line two\nGood catch\n[Image: chart.png]\n[Reactions: 💜 (Meghana Bhat), 👍 (Drew Council, Alice Smith, +2 others)]",
		);

		const withoutReactions = formatTranscript(
			messages,
			{},
			{
				...DEFAULT_FORMAT_OPTIONS,
				includeHeader: false,
				includeTimestamps: false,
				includeReactions: false,
			},
		);
		expect(withoutReactions).not.toContain("Reactions");
	});

	test("keeps reactions attached to their specific message inside a grouped turn", () => {
		const output = formatTranscript(
			[
				{
					id: "1",
					sender: "Meghana Bhat",
					timestamp: baseTime,
					text: "First thought",
					reactions: [{ emoji: "💜", count: 1, reactors: ["Drew Council"] }],
				},
				{
					id: "2",
					sender: "Meghana Bhat",
					timestamp: baseTime + min,
					text: "Second thought",
				},
			],
			{},
			{ ...DEFAULT_FORMAT_OPTIONS, includeHeader: false },
		);

		expect(output).toBe(
			"**Meghana Bhat** (10:30 AM):\nFirst thought\n[Reactions: 💜 (Drew Council)]\n\nSecond thought",
		);
	});

	test("respects groupConsecutive = false", () => {
		const output = formatTranscript(
			[
				{ id: "1", sender: "Drew", timestamp: baseTime, text: "one" },
				{ id: "2", sender: "Drew", timestamp: baseTime + min, text: "two" },
			],
			{},
			{
				...DEFAULT_FORMAT_OPTIONS,
				includeHeader: false,
				groupConsecutive: false,
			},
		);

		expect(output).toBe(
			"**Drew** (10:30 AM):\none\n\n**Drew** (10:31 AM):\ntwo",
		);
	});
});

describe("summarizeSelection", () => {
	test("counts participants, tokens, and time span", () => {
		const messages: TranscriptMessage[] = [
			{ id: "1", sender: "Meghana", timestamp: baseTime, text: "hello there" },
			{
				id: "2",
				sender: "Drew",
				timestamp: baseTime + 5 * min,
				text: "general kenobi",
			},
			{ id: "3", sender: "Meghana", timestamp: baseTime + 6 * min, text: "!" },
		];
		const text = formatTranscript(messages);
		const summary = summarizeSelection(messages, text);
		expect(summary.messageCount).toBe(3);
		expect(summary.participants).toEqual(["Meghana", "Drew"]);
		expect(summary.timeSpan).toBe("10:30 AM – 10:36 AM");
		expect(summary.charCount).toBe(text.length);
		expect(summary.estimatedTokens).toBe(Math.ceil(text.length / 4));
	});
});
