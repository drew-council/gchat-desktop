// Adds a "Copy text" button to the toolbar Chat shows when hovering a message.
//
// Chat's markup is minified, so these selectors lean on the attributes that
// look least likely to change between its releases.

import { startTranscriptSelection } from "./transcript";
import { extractMessageText } from "./transcript/extract";

/** Marks where the "More actions" menu sits in a message's hover toolbar. */
const MORE_ACTIONS = "[data-more-actions-menu-button-id]";
/** A message, whose `data-id` is its message ID. */
const MESSAGE = 'div[data-id][role="group"]';
/** The formatted text of a message. */
const MESSAGE_TEXT = 'div[jsname="bgckF"]';
/** Chat's handlers that show a button's tooltip and hover state, but not its click. */
const HOVER_ACTIONS = /^(pointerenter|pointerleave|focus|blur):/;

const COPY_CLASS = "gchat-desktop-copy";
const TRANSCRIPT_CLASS = "gchat-desktop-transcript";
// Material Symbols' content_copy, check, and checklist.
const COPY_ICON =
	"M360-240q-33 0-56.5-23.5T280-320v-480q0-33 23.5-56.5T360-880h360q33 0 56.5 23.5T800-800v480q0 33-23.5 56.5T720-240H360Zm0-80h360v-480H360v480ZM200-80q-33 0-56.5-23.5T120-160v-560h80v560h440v80H200Zm160-240v-480 480Z";
const COPIED_ICON = "M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z";
const TRANSCRIPT_ICON =
	"M222-200 80-342l56-56 85 85 170-170 56 57-225 226Zm0-320L80-662l56-56 85 85 170-170 56 57-225 226Zm298 240v-80h360v80H520Zm0-320v-80h360v80H520Z";

let tooltipCount = 0;

/**
 * Copies a message's text: keeps Chat's HTML for rich-text targets, and builds
 * plain text from the DOM so custom-label hyperlinks (`[text](url)`), inline
 * code, and emojis aren't lost when pasting into plain-text fields or LLMs.
 */
async function copyMessageText(text: Element) {
	const selection = getSelection();
	if (!selection) return;
	const saved = Array.from({ length: selection.rangeCount }, (_, i) =>
		selection.getRangeAt(i),
	);
	selection.selectAllChildren(text);
	const clipboardData = new DataTransfer();
	text.dispatchEvent(
		new ClipboardEvent("copy", {
			clipboardData,
			bubbles: true,
			cancelable: true,
		}),
	);
	const fallbackPlain =
		clipboardData.getData("text/plain") || selection.toString();
	const html = clipboardData.getData("text/html");
	selection.removeAllRanges();
	for (const range of saved) selection.addRange(range);

	const plain = extractMessageText(text) || fallbackPlain;
	const item: Record<string, Blob> = {
		"text/plain": new Blob([plain], { type: "text/plain" }),
	};
	if (html) item["text/html"] = new Blob([html], { type: "text/html" });
	await navigator.clipboard.write([new ClipboardItem(item)]);
}

/** Clones a toolbar button from Chat's "More actions" trigger so styling and tooltips match. */
function cloneToolbarButton(
	source: Element,
	className: string,
	label: string,
	iconPath: string,
) {
	const wrapper = source.cloneNode(true) as Element;
	wrapper.classList.add(className);
	const button = wrapper.querySelector("button");
	const tooltip = wrapper.querySelector("[role=tooltip]");
	const svg = wrapper.querySelector("svg");
	if (!button || !tooltip || !svg) return undefined;

	for (const name of ["jsname", "jslog", "aria-expanded", "aria-haspopup"]) {
		button.removeAttribute(name);
	}
	const actions = (button.getAttribute("jsaction") ?? "")
		.split(";")
		.map((action) => action.trim())
		.filter((action) => HOVER_ACTIONS.test(action));
	button.setAttribute("jsaction", actions.join(";"));
	button.setAttribute("aria-label", label);
	tooltip.id = `${className}-tooltip-${++tooltipCount}`;
	tooltip.textContent = label;
	button.setAttribute("data-tooltip-id", tooltip.id);

	svg.setAttribute("viewBox", "0 -960 960 960");
	const icon = document.createElementNS("http://www.w3.org/2000/svg", "path");
	icon.setAttribute("d", iconPath);
	svg.replaceChildren(icon);

	return { wrapper, button, icon };
}

/**
 * Adds copy and transcript-selection buttons before "More actions", cloned
 * from it so they match Chat's styling and tooltips, with clicks left to us.
 */
function addToolbarButtons(moreActions: Element) {
	const message = moreActions.closest(MESSAGE);
	const source = moreActions.nextElementSibling?.querySelector(
		"[data-is-tooltip-wrapper]",
	);
	if (!message?.querySelector(MESSAGE_TEXT) || !source) return;

	const parent = moreActions.parentElement;
	if (!parent) return;

	if (!parent.querySelector(`.${COPY_CLASS}`)) {
		const copy = cloneToolbarButton(source, COPY_CLASS, "Copy text", COPY_ICON);
		if (copy) {
			let reset: ReturnType<typeof setTimeout> | undefined;
			copy.button.addEventListener("click", (event) => {
				// Keep Chat's document-level handlers from treating this as a click on the message.
				event.stopPropagation();
				// Look the text up now, since Chat may have re-rendered the message.
				const text = copy.button.closest(MESSAGE)?.querySelector(MESSAGE_TEXT);
				if (!text) return;
				void copyMessageText(text).then(() => {
					copy.icon.setAttribute("d", COPIED_ICON);
					clearTimeout(reset);
					reset = setTimeout(
						() => copy.icon.setAttribute("d", COPY_ICON),
						1500,
					);
				});
			});
			moreActions.before(copy.wrapper);
		}
	}

	if (!parent.querySelector(`.${TRANSCRIPT_CLASS}`)) {
		const transcript = cloneToolbarButton(
			source,
			TRANSCRIPT_CLASS,
			"Export transcript",
			TRANSCRIPT_ICON,
		);
		if (transcript) {
			transcript.button.addEventListener("click", (event) => {
				event.stopPropagation();
				const msg = transcript.button.closest<HTMLElement>(MESSAGE);
				if (!msg) return;
				startTranscriptSelection(msg);
			});
			moreActions.before(transcript.wrapper);
		}
	}
}

export function installCopyButton() {
	// Chat only renders the toolbar for the hovered message, so watch for it
	// appearing (and Chat re-rendering it without our buttons).
	new MutationObserver(() => {
		for (const moreActions of document.querySelectorAll(MORE_ACTIONS)) {
			const parent = moreActions.parentElement;
			if (
				!parent?.querySelector(`.${COPY_CLASS}`) ||
				!parent?.querySelector(`.${TRANSCRIPT_CLASS}`)
			) {
				addToolbarButtons(moreActions);
			}
		}
	}).observe(document, { childList: true, subtree: true });
}
