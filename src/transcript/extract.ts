// Extracts messages, formatting, and conversation metadata from Chat's DOM.
//
// Chat's markup is minified, so selectors lean on ARIA roles and data
// attributes first, and fall back to `jsname`s where nothing else marks them.

import { unwrapRedirect } from "../links";
import type {
	MessageReaction,
	QuotedMessage,
	TranscriptContext,
	TranscriptMessage,
} from "./format";

/** A rendered message in either a conversation stream or a thread view. */
export const MESSAGE_SELECTOR = 'div[data-id][role="group"]';
const MESSAGE_TEXT = 'div[jsname="bgckF"]';
const DETAILED_THREAD = '[data-topic-id][data-is-detailed-thread-view="true"]';
const CONVERSATION = "[data-group-id][data-navigation-type]";
const QUOTE_CONTAINER = '[jsname="d9SUbc"]';
const QUOTE_TEXT = '[jsname="Yj53ue"]';
/** Visually hidden screen-reader labels Chat mixes into message markup. */
const SR_ONLY_CLASSES = new Set(["Lphf0c", "cPjwNc"]);

function isHidden(element: Element): boolean {
	if (
		element.getAttribute("role") === "tooltip" ||
		element.hasAttribute("hidden")
	) {
		return true;
	}
	if (element instanceof HTMLElement && element.style.display === "none") {
		return true;
	}
	for (const cls of element.classList) {
		if (SR_ONLY_CLASSES.has(cls)) return true;
	}
	if (
		element.isConnected &&
		typeof getComputedStyle === "function" &&
		getComputedStyle(element).display === "none"
	) {
		return true;
	}
	return false;
}

function formatInlineCode(content: string): string {
	const trimmed = content.replace(/\n+/g, " ");
	if (!trimmed) return "";
	if (!trimmed.includes("`")) return `\`${trimmed}\``;
	return `\`\` ${trimmed} \`\``;
}

function formatCodeBlock(content: string): string {
	const trimmed = content.replace(/^\n+|\n+$/g, "");
	if (!trimmed) return "";
	return `\n\`\`\`\n${trimmed}\n\`\`\`\n`;
}

export function formatLink(label: string, rawHref: string): string {
	const href = unwrapRedirect(rawHref);
	const cleanLabel = label.trim();
	if (!cleanLabel) return href;

	const withoutScheme = href.replace(/^https?:\/\//, "");
	const withoutMailto = href.replace(/^mailto:/, "");
	if (
		cleanLabel === href ||
		cleanLabel === rawHref ||
		cleanLabel === withoutScheme ||
		cleanLabel === withoutMailto
	) {
		return cleanLabel === withoutMailto && href.startsWith("mailto:")
			? cleanLabel
			: href;
	}

	// Chat truncates long displayed URLs with an ellipsis; prefer the full URL.
	const strippedEllipsis = cleanLabel.replace(/(\.\.\.|…)$/, "");
	if (
		strippedEllipsis !== cleanLabel &&
		strippedEllipsis.length >= 8 &&
		(href.startsWith(strippedEllipsis) ||
			withoutScheme.startsWith(strippedEllipsis))
	) {
		return href;
	}

	return `[${cleanLabel}](${href})`;
}

/** Walks a Chat message text subtree and renders clean Markdown-ish plain text. */
export function renderNodeText(node: Node): string {
	if (node.nodeType === Node.TEXT_NODE) {
		return node.textContent ?? "";
	}
	if (node.nodeType !== Node.ELEMENT_NODE) return "";

	const el = node as Element;
	if (isHidden(el)) return "";

	// Quoted reply blocks are extracted separately into `message.quote`.
	if (el.matches(QUOTE_CONTAINER) || el.querySelector(QUOTE_CONTAINER)) {
		return "";
	}

	const tag = el.tagName;
	if (tag === "BR") return "\n";
	if (tag === "IMG") {
		return el.getAttribute("data-emoji") ?? el.getAttribute("alt") ?? "";
	}

	if (tag === "PRE" || el.classList.contains("FMTudf")) {
		return formatCodeBlock(el.textContent ?? "");
	}
	if (tag === "CODE" || el.classList.contains("U8d2H")) {
		const inner = [...el.childNodes].map(renderNodeText).join("");
		return formatInlineCode(inner);
	}

	const children = [...el.childNodes].map(renderNodeText).join("");

	if (tag === "A") {
		const href = el.getAttribute("href");
		return href ? formatLink(children, href) : children;
	}
	if (tag === "B" || tag === "STRONG") {
		return children.trim() ? `**${children.trim()}**` : children;
	}
	if (tag === "I" || tag === "EM") {
		return children.trim() ? `*${children.trim()}*` : children;
	}
	if (tag === "S" || tag === "DEL" || tag === "STRIKE") {
		return children.trim() ? `~~${children.trim()}~~` : children;
	}
	if (tag === "LI") {
		return `\n- ${children.trim()}`;
	}
	if (tag === "UL" || tag === "OL") {
		return `\n${children.trim()}\n`;
	}
	if (tag === "P" || tag === "DIV") {
		return children ? `${children}\n` : "";
	}

	return children;
}

function cleanText(raw: string): string {
	return raw
		.replace(/\r\n?/g, "\n")
		.replace(/[ \t]+\n/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/** Extracts clean plain/Markdown text from a Chat message's `div[jsname="bgckF"]`. */
export function extractMessageText(textRoot: Element): string {
	return cleanText([...textRoot.childNodes].map(renderNodeText).join(""));
}

function extractQuote(textRoot: Element): QuotedMessage | undefined {
	const quoteEl = textRoot.querySelector(QUOTE_CONTAINER);
	if (!quoteEl) return undefined;
	const sender =
		quoteEl.querySelector("[data-name]")?.getAttribute("data-name") ??
		undefined;
	const bodyEl = quoteEl.querySelector(QUOTE_TEXT);
	if (!bodyEl) return undefined;
	const text = cleanText([...bodyEl.childNodes].map(renderNodeText).join(""));
	if (!text) return undefined;
	return { sender, text };
}

function extractAttachments(message: Element): string[] {
	const found: string[] = [];
	const seen = new Set<string>();
	const add = (label: string) => {
		if (!seen.has(label)) {
			seen.add(label);
			found.push(label);
		}
	};

	for (const img of message.querySelectorAll("img")) {
		if (
			img.closest("[data-member-id]") ||
			img.hasAttribute("data-emoji") ||
			img.closest('[jsname="WbL0Ac"]') ||
			img.closest(MESSAGE_TEXT)
		) {
			continue;
		}
		const src = img.getAttribute("src") ?? "";
		if (!src.includes("chat_attachment") && !img.closest('[role="button"]')) {
			continue;
		}
		const name = img.getAttribute("alt")?.trim();
		add(name ? `Image: ${name}` : "Image attachment");
	}

	return found;
}

const REACTION_ITEM = '[role="listitem"][data-id^="emoji/"]';
const REACTION_POPOVER = '[jsname="aRRSJd"]';
const REACTION_HYDRATE_TIMEOUT_MS = 750;
const REACTION_POLL_MS = 25;

/** Resolves the signed-in user's full display name, for "You reacted" fallbacks. */
function detectSelfName(): string | undefined {
	const selfHeading = [
		...document.querySelectorAll('span[role="heading"][data-name]'),
	].find((el) => el.textContent?.trim() === "You");
	const fromHeading = selfHeading?.getAttribute("data-name")?.trim();
	if (fromHeading) return fromHeading;

	const accountAria = document
		.querySelector('a[aria-label^="Google Account:"]')
		?.getAttribute("aria-label");
	const match = /^Google Account:\s*([^\n(]+)/i.exec(accountAria ?? "");
	return match?.[1]?.trim() || undefined;
}

function readPopoverReactors(item: Element): string[] {
	const popover = item.querySelector(REACTION_POPOVER);
	if (!popover) return [];
	const names: string[] = [];
	const seen = new Set<string>();
	const add = (raw: string | null | undefined) => {
		const name = raw?.trim();
		if (name && !seen.has(name)) {
			seen.add(name);
			names.push(name);
		}
	};

	for (const el of popover.querySelectorAll("[data-name]")) {
		add(el.getAttribute("data-name"));
	}
	if (names.length === 0) {
		for (const el of popover.querySelectorAll(
			'[role="listitem"][aria-label]',
		)) {
			add(el.getAttribute("aria-label"));
		}
	}
	return names;
}

function extractReactions(message: Element): MessageReaction[] {
	const reactions: MessageReaction[] = [];
	const selfName = detectSelfName();

	for (const item of message.querySelectorAll(REACTION_ITEM)) {
		const img =
			item.querySelector("img[data-emoji]") ?? item.querySelector("img[alt]");
		const emoji =
			img?.getAttribute("data-emoji") ||
			img?.getAttribute("alt")?.trim() ||
			item.querySelector(".R3Lsec")?.textContent?.trim() ||
			item.getAttribute("data-id")?.split("/").at(-1);
		if (!emoji) continue;

		const count = Number(item.getAttribute("data-count")) || 1;
		const reactors = readPopoverReactors(item);
		if (reactors.length === 0) {
			const buttonAria =
				item.querySelector('[jsname="fYOGq"]')?.getAttribute("aria-label") ??
				"";
			if (/\bYou reacted\b/i.test(buttonAria)) {
				reactors.push(selfName ?? "You");
			}
		}

		reactions.push({
			emoji,
			count,
			reactors: reactors.length > 0 ? reactors : undefined,
		});
	}
	return reactions;
}

/**
 * Triggers Chat's lazy reaction-reactor popover on reaction pills whose
 * reactor names aren't in the DOM yet, so exports include full names.
 * Chat's popover itself is kept hidden via `page.css` during selection mode.
 */
export async function hydrateReactions(
	messages: Iterable<Element>,
): Promise<boolean> {
	const pending: Element[] = [];
	for (const message of messages) {
		for (const item of message.querySelectorAll(REACTION_ITEM)) {
			if (readPopoverReactors(item).length > 0) continue;
			pending.push(item);
		}
	}
	if (pending.length === 0) return false;

	for (const item of pending) {
		item.dispatchEvent(
			new MouseEvent("mouseover", {
				bubbles: true,
				cancelable: true,
				relatedTarget: document.body,
			}),
		);
	}

	const deadline = performance.now() + REACTION_HYDRATE_TIMEOUT_MS;
	while (performance.now() < deadline) {
		if (pending.every((item) => readPopoverReactors(item).length > 0)) break;
		await new Promise((resolve) => setTimeout(resolve, REACTION_POLL_MS));
	}

	let hydrated = false;
	for (const item of pending) {
		if (readPopoverReactors(item).length > 0) hydrated = true;
		item.dispatchEvent(
			new MouseEvent("mouseout", {
				bubbles: true,
				cancelable: true,
				relatedTarget: document.body,
			}),
		);
	}
	return hydrated;
}

/** Finds the conversation or thread container that owns `message`. */
export function findContainerForMessage(message: Element): HTMLElement {
	const thread = message.closest<HTMLElement>(DETAILED_THREAD);
	if (thread) return thread;
	const conversation = message.closest<HTMLElement>(CONVERSATION);
	if (conversation) return conversation;
	return message.closest<HTMLElement>('[role="main"]') ?? document.body;
}

/** Returns all rendered message elements belonging directly to `container`. */
export function getMessagesInContainer(container: Element): HTMLElement[] {
	const isThread = container.matches(DETAILED_THREAD);
	const all = [...container.querySelectorAll<HTMLElement>(MESSAGE_SELECTOR)];
	return all.filter((el) => {
		// When selecting inside a main conversation, ignore messages in any nested
		// side-panel thread so the two streams never mix.
		const owningThread = el.closest(DETAILED_THREAD);
		return isThread ? owningThread === container : owningThread === null;
	});
}

/** Extracts the conversation/thread title for the transcript header. */
export function extractContext(container: Element): TranscriptContext {
	const isThread = container.matches(DETAILED_THREAD);
	const directLabel = container.getAttribute("aria-label")?.trim();
	if (directLabel) return { title: directLabel, isThread };

	const ancestorGroup = container.closest("[data-group-id][aria-label]");
	const groupLabel = ancestorGroup?.getAttribute("aria-label")?.trim();
	if (groupLabel) return { title: groupLabel, isThread };

	// Home split-pane thread header has a breadcrumb button (`jsname="eNEp4e"`).
	const splitRoot = container.closest("d-view") ?? container.parentElement;
	const breadcrumb = splitRoot?.querySelector('[jsname="eNEp4e"]');
	if (breadcrumb) {
		const visibleSpan = [...breadcrumb.querySelectorAll("span")].find(
			(span) =>
				span.children.length === 0 &&
				!isHidden(span) &&
				span.textContent?.trim(),
		);
		const fromSpan = visibleSpan?.textContent?.trim();
		if (fromSpan) return { title: fromSpan, isThread };

		const aria = breadcrumb.getAttribute("aria-label") ?? "";
		const match = /^Open (.+?) Thread/i.exec(aria);
		if (match?.[1]) return { title: match[1].trim(), isThread };
	}

	const title = document.title.replace(/\s*[-–—]\s*Chat$/i, "").trim();
	return {
		title: title && title !== "Chat" ? title : undefined,
		isThread,
	};
}

/** Extracts a single message's structured data from its `[data-id]` element. */
export function extractMessage(
	element: Element,
): TranscriptMessage | undefined {
	const id = element.getAttribute("data-id");
	if (!id) return undefined;

	const sender =
		element
			.querySelector('span[role="heading"][data-name]')
			?.getAttribute("data-name")
			?.trim() ||
		[...element.querySelectorAll("[data-name]")]
			.find((el) => !el.closest(MESSAGE_TEXT))
			?.getAttribute("data-name")
			?.trim() ||
		"Unknown";

	const tsAttr = element
		.querySelector("[data-absolute-timestamp]")
		?.getAttribute("data-absolute-timestamp");
	const parsedTs = tsAttr ? Number(tsAttr) : Number.NaN;
	const timestamp =
		Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : undefined;

	const textRoot = element.querySelector(MESSAGE_TEXT);
	const quote = textRoot ? extractQuote(textRoot) : undefined;
	const text = textRoot ? extractMessageText(textRoot) : "";

	const attachments = extractAttachments(element);
	const reactions = extractReactions(element);

	return {
		id,
		sender,
		timestamp,
		text,
		quote,
		attachments: attachments.length > 0 ? attachments : undefined,
		reactions: reactions.length > 0 ? reactions : undefined,
	};
}
