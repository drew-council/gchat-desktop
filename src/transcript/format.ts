// Formats a selection of Chat messages into clean, LLM-friendly plain text.

export interface QuotedMessage {
	sender?: string;
	text: string;
}

export interface MessageReaction {
	emoji: string;
	count: number;
	/** Full names of people who reacted with this emoji, when available. */
	reactors?: string[];
}

export interface TranscriptMessage {
	id: string;
	sender: string;
	/** Epoch milliseconds, when Chat provides an absolute timestamp. */
	timestamp?: number;
	text: string;
	quote?: QuotedMessage;
	attachments?: string[];
	reactions?: MessageReaction[];
}

export interface TranscriptContext {
	title?: string;
	isThread?: boolean;
}

export interface FormatOptions {
	includeHeader: boolean;
	includeTimestamps: boolean;
	includeReactions: boolean;
	groupConsecutive: boolean;
}

export const DEFAULT_FORMAT_OPTIONS: FormatOptions = {
	includeHeader: true,
	includeTimestamps: true,
	includeReactions: true,
	groupConsecutive: true,
};

export interface SelectionSummary {
	messageCount: number;
	participants: string[];
	timeSpan?: string;
	charCount: number;
	wordCount: number;
	estimatedTokens: number;
}

/** Max gap between messages from the same sender to keep them under one header. */
const GROUP_WINDOW_MS = 5 * 60 * 1000;

function dayKey(timestamp: number): string {
	const date = new Date(timestamp);
	return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function formatTime(timestamp: number): string {
	return new Date(timestamp).toLocaleTimeString("en-US", {
		hour: "numeric",
		minute: "2-digit",
	});
}

function formatDate(timestamp: number, includeYear = true): string {
	return new Date(timestamp).toLocaleDateString("en-US", {
		month: "short",
		day: "numeric",
		...(includeYear ? { year: "numeric" } : {}),
	});
}

function formatSpan(timestamps: number[]): string | undefined {
	const first = timestamps[0];
	const last = timestamps.at(-1);
	if (first === undefined || last === undefined) return undefined;
	if (dayKey(first) === dayKey(last)) {
		const date = formatDate(first);
		if (formatTime(first) === formatTime(last)) {
			return `${date}, ${formatTime(first)}`;
		}
		return `${date}, ${formatTime(first)} – ${formatTime(last)}`;
	}
	const sameYear =
		new Date(first).getFullYear() === new Date(last).getFullYear();
	return `${formatDate(first, !sameYear)} – ${formatDate(last, true)}`;
}

function formatShortSpan(timestamps: number[]): string | undefined {
	const first = timestamps[0];
	const last = timestamps.at(-1);
	if (first === undefined || last === undefined) return undefined;
	if (dayKey(first) === dayKey(last)) {
		const start = formatTime(first);
		const end = formatTime(last);
		return start === end ? start : `${start} – ${end}`;
	}
	return `${formatDate(first, false)} – ${formatDate(last, false)}`;
}

function formatQuote(quote: QuotedMessage): string {
	const lines = quote.text.trim().split("\n");
	return lines
		.map((line, index) => {
			if (index === 0 && quote.sender) return `> **${quote.sender}:** ${line}`;
			return `> ${line}`;
		})
		.join("\n");
}

function formatReaction(reaction: MessageReaction): string {
	const names = (reaction.reactors ?? []).map((n) => n.trim()).filter(Boolean);
	if (names.length > 0) {
		const remaining = reaction.count - names.length;
		const list =
			remaining > 0
				? [...names, `+${remaining} ${remaining === 1 ? "other" : "others"}`]
				: names;
		return `${reaction.emoji} (${list.join(", ")})`;
	}
	return reaction.count > 1
		? `${reaction.emoji} ×${reaction.count}`
		: reaction.emoji;
}

function formatBody(
	message: TranscriptMessage,
	options: FormatOptions,
): string {
	const parts: string[] = [];
	if (message.quote?.text.trim()) {
		parts.push(formatQuote(message.quote));
	}
	const body = message.text.trim();
	if (body) parts.push(body);
	if (message.attachments && message.attachments.length > 0) {
		parts.push(message.attachments.map((item) => `[${item}]`).join("\n"));
	}
	if (
		options.includeReactions &&
		message.reactions &&
		message.reactions.length > 0
	) {
		const rendered = message.reactions.map(formatReaction).join(", ");
		parts.push(`[Reactions: ${rendered}]`);
	}
	return parts.join("\n");
}

function isMultiBlock(body: string): boolean {
	return body.includes("\n");
}

export function formatTranscript(
	messages: readonly TranscriptMessage[],
	context: TranscriptContext = {},
	options: FormatOptions = DEFAULT_FORMAT_OPTIONS,
): string {
	if (messages.length === 0) return "";

	const timestamps = messages
		.map((m) => m.timestamp)
		.filter((t): t is number => typeof t === "number" && Number.isFinite(t));
	const multiDay =
		timestamps.length >= 2 &&
		dayKey(timestamps[0]!) !== dayKey(timestamps.at(-1)!);

	const sections: string[] = [];

	if (options.includeHeader) {
		const title = context.title?.trim() || "Chat transcript";
		const heading = context.isThread ? `# ${title} (Thread)` : `# ${title}`;
		const metaParts: string[] = [];
		const span = formatSpan(timestamps);
		if (span) metaParts.push(span);
		metaParts.push(
			`${messages.length} ${messages.length === 1 ? "message" : "messages"}`,
		);
		sections.push(`${heading}\n${metaParts.join(" · ")}`);
	}

	let lastDay: string | undefined;
	let lastSender: string | undefined;
	let lastTimestamp: number | undefined;
	let currentTurnLines: string[] = [];
	let lastBodyWasMulti = false;

	const flushTurn = () => {
		if (currentTurnLines.length > 0) {
			sections.push(currentTurnLines.join("\n"));
			currentTurnLines = [];
		}
	};

	for (const message of messages) {
		const body = formatBody(message, options) || "(empty message)";
		const day =
			message.timestamp !== undefined ? dayKey(message.timestamp) : undefined;

		if (multiDay && day && day !== lastDay) {
			flushTurn();
			sections.push(`--- ${formatDate(message.timestamp!)} ---`);
			lastDay = day;
			lastSender = undefined;
			lastTimestamp = undefined;
		} else if (day && !lastDay) {
			lastDay = day;
		}

		const withinWindow =
			lastTimestamp === undefined ||
			message.timestamp === undefined ||
			Math.abs(message.timestamp - lastTimestamp) < GROUP_WINDOW_MS;

		const canGroup =
			options.groupConsecutive &&
			lastSender === message.sender &&
			withinWindow &&
			currentTurnLines.length > 0;

		if (canGroup) {
			if (lastBodyWasMulti || isMultiBlock(body)) {
				currentTurnLines.push("", body);
			} else {
				currentTurnLines.push(body);
			}
		} else {
			flushTurn();
			const timePart =
				options.includeTimestamps && message.timestamp !== undefined
					? ` (${formatTime(message.timestamp)})`
					: "";
			currentTurnLines = [`**${message.sender}**${timePart}:`, body];
		}

		lastSender = message.sender;
		lastTimestamp = message.timestamp ?? lastTimestamp;
		lastBodyWasMulti = isMultiBlock(body);
	}

	flushTurn();
	return sections.join("\n\n");
}

export function summarizeSelection(
	messages: readonly TranscriptMessage[],
	formattedText: string,
): SelectionSummary {
	const participants: string[] = [];
	const seen = new Set<string>();
	const timestamps: number[] = [];

	for (const message of messages) {
		if (!seen.has(message.sender)) {
			seen.add(message.sender);
			participants.push(message.sender);
		}
		if (
			typeof message.timestamp === "number" &&
			Number.isFinite(message.timestamp)
		) {
			timestamps.push(message.timestamp);
		}
	}

	const trimmed = formattedText.trim();
	const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
	const charCount = formattedText.length;

	return {
		messageCount: messages.length,
		participants,
		timeSpan: formatShortSpan(timestamps),
		charCount,
		wordCount,
		estimatedTokens: charCount > 0 ? Math.max(1, Math.ceil(charCount / 4)) : 0,
	};
}
