// Interactive range selector and formatted transcript exporter for Chat.
//
// Starts from a message's hover toolbar, highlights selected messages directly
// in Chat's DOM with live range preview, and shows a floating dock + optional
// live preview inside a closed shadow root.

import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { TranscriptDock } from "./dock";
import dockCss from "./dock.css" with { type: "text" };
import {
	extractContext,
	extractMessage,
	findContainerForMessage,
	getMessagesInContainer,
	hydrateReactions,
	MESSAGE_SELECTOR,
} from "./extract";
import {
	DEFAULT_FORMAT_OPTIONS,
	type FormatOptions,
	formatTranscript,
	summarizeSelection,
	type TranscriptMessage,
} from "./format";
import { computeTranscriptLayout } from "./layout";
import pageCss from "./page.css" with { type: "text" };
import {
	applyMessageClick,
	computeHoverPreview,
	computeVisualStates,
	createSelection,
	type SelectionState,
	selectAllMessages,
	selectToLatest,
} from "./selection";

const OPTIONS_STORAGE_KEY = "gchat-desktop:transcript-options:v2";
const ACTIVE_ATTR = "data-gchat-transcript-active";
const SPLIT_ATTR = "data-gchat-transcript-split";
const SPLIT_ACTIVE_ATTR = "data-gchat-transcript-split-active";
const ITEM_ATTR = "data-gchat-transcript-item";
const STATE_ATTR = "data-gchat-transcript-state";
const POS_ATTR = "data-gchat-transcript-pos";
const EDGE_ATTR = "data-gchat-transcript-edge";
const PREVIEW_ATTR = "data-gchat-transcript-preview";
const PREVIEW_INSET_VAR = "--gchat-transcript-preview-inset";

const CONTAINED_EVENTS = [
	"keydown",
	"keyup",
	"keypress",
	"pointerdown",
	"pointerup",
	"mousedown",
	"mouseup",
	"click",
	"wheel",
];

function loadOptions(): FormatOptions {
	try {
		const raw = localStorage.getItem(OPTIONS_STORAGE_KEY);
		if (!raw) return { ...DEFAULT_FORMAT_OPTIONS };
		const parsed = JSON.parse(raw) as Partial<FormatOptions>;
		return {
			includeHeader:
				typeof parsed.includeHeader === "boolean"
					? parsed.includeHeader
					: DEFAULT_FORMAT_OPTIONS.includeHeader,
			includeTimestamps:
				typeof parsed.includeTimestamps === "boolean"
					? parsed.includeTimestamps
					: DEFAULT_FORMAT_OPTIONS.includeTimestamps,
			includeReactions:
				typeof parsed.includeReactions === "boolean"
					? parsed.includeReactions
					: DEFAULT_FORMAT_OPTIONS.includeReactions,
			groupConsecutive:
				typeof parsed.groupConsecutive === "boolean"
					? parsed.groupConsecutive
					: DEFAULT_FORMAT_OPTIONS.groupConsecutive,
		};
	} catch {
		return { ...DEFAULT_FORMAT_OPTIONS };
	}
}

function saveOptions(options: FormatOptions) {
	try {
		localStorage.setItem(OPTIONS_STORAGE_KEY, JSON.stringify(options));
	} catch {
		// Ignore storage quota or private mode failures.
	}
}

/**
 * Finds the horizontal split flex container (like Home's split view or a
 * side-panel thread) that narrows `container`, leaving the app's left sidebar
 * untouched so only the adjacent pane collapses during selection.
 */
function findSplitHost(
	container: HTMLElement,
): { parent: HTMLElement; column: HTMLElement } | undefined {
	let current: HTMLElement | null = container;
	while (current?.parentElement && current.parentElement !== document.body) {
		const parent: HTMLElement = current.parentElement;
		const style = getComputedStyle(parent);
		if (style.display === "flex" || style.display === "inline-flex") {
			const childRect = current.getBoundingClientRect();
			const parentRect = parent.getBoundingClientRect();
			const hasDirectNav = [...parent.children].some(
				(child) =>
					child.matches('[role="navigation"]') ||
					child.querySelector(':scope > [role="navigation"]'),
			);
			if (
				childRect.width > 0 &&
				parentRect.width - childRect.width > 200 &&
				parentRect.left >= 40 &&
				!hasDirectNav
			) {
				return { parent, column: current };
			}
		}
		current = parent;
	}
	return undefined;
}

class TranscriptSession {
	#container: HTMLElement;
	#splitHost: { parent: HTMLElement; column: HTMLElement } | undefined;
	#pageSheet: CSSStyleSheet;
	#host = document.createElement("div");
	#shadow: ShadowRoot;
	#root: Root;
	#options: FormatOptions = loadOptions();
	#state: SelectionState;
	#hoveredId: string | undefined;
	#suppressPreviewForId: string | undefined;
	#shiftDown = false;
	#previewOpen = false;
	#copied = false;
	#destroyed = false;
	#hydration: Promise<void> | undefined;
	#closeTimer: ReturnType<typeof setTimeout> | undefined;
	#rafSync: number | undefined;
	#snapshots = new Map<string, TranscriptMessage>();
	#orderedIds: string[] = [];
	#domElements = new Map<string, HTMLElement>();
	#mutationObserver: MutationObserver;
	#resizeObserver: ResizeObserver;
	#onDestroy: () => void;

	constructor(initialMessage: HTMLElement, onDestroy: () => void) {
		this.#onDestroy = onDestroy;
		this.#container = findContainerForMessage(initialMessage);
		const initialId = initialMessage.getAttribute("data-id") ?? "";
		this.#state = initialId
			? createSelection(initialId)
			: { selectedIds: new Set() };

		this.#shadow = this.#host.attachShadow({ mode: "closed" });
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(dockCss);
		this.#shadow.adoptedStyleSheets = [sheet];
		for (const type of CONTAINED_EVENTS) {
			this.#host.addEventListener(type, (event) => event.stopPropagation());
		}
		const mount = document.createElement("div");
		this.#shadow.append(mount);
		this.#root = createRoot(mount);
		document.body.append(this.#host);

		this.#pageSheet = new CSSStyleSheet();
		this.#pageSheet.replaceSync(pageCss);
		document.adoptedStyleSheets = [
			...document.adoptedStyleSheets,
			this.#pageSheet,
		];

		this.#container.setAttribute(ACTIVE_ATTR, "true");
		// In split view, temporarily expand the active pane to full width so
		// scrolling history and picking start/end messages has generous room.
		const beforeWidth = this.#container.getBoundingClientRect().width;
		this.#splitHost = findSplitHost(this.#container);
		if (this.#splitHost) {
			this.#splitHost.parent.setAttribute(SPLIT_ATTR, "true");
			this.#splitHost.column.setAttribute(SPLIT_ACTIVE_ATTR, "true");
			const afterWidth = this.#container.getBoundingClientRect().width;
			if (afterWidth - beforeWidth > 100) {
				initialMessage.scrollIntoView({
					block: "center",
					behavior: "instant",
				});
			}
		}
		this.#scanDom();

		this.#container.addEventListener("click", this.#onContainerClick, {
			capture: true,
		});
		this.#container.addEventListener("pointermove", this.#onPointerMove, {
			passive: true,
		});
		this.#container.addEventListener("pointerleave", this.#onPointerLeave);
		window.addEventListener("keydown", this.#onKeyDown, { capture: true });
		window.addEventListener("keyup", this.#onKeyUp, { capture: true });
		window.addEventListener("resize", this.#onLayoutChange);
		navigation.addEventListener("currententrychange", this.#onNavigate);

		this.#mutationObserver = new MutationObserver(() => {
			if (!this.#container.isConnected) {
				this.destroy();
				return;
			}
			this.#scheduleSync();
		});
		this.#mutationObserver.observe(this.#container, {
			childList: true,
			subtree: true,
		});

		this.#resizeObserver = new ResizeObserver(this.#onLayoutChange);
		this.#resizeObserver.observe(this.#container);

		this.#render();
		this.#hydrateSelectedReactions();
	}

	#scheduleSync() {
		if (this.#rafSync !== undefined) return;
		this.#rafSync = requestAnimationFrame(() => {
			this.#rafSync = undefined;
			this.#scanDom();
			this.#render();
		});
	}

	#scanDom() {
		const elements = getMessagesInContainer(this.#container);
		const domIds: string[] = [];
		this.#domElements.clear();

		for (const el of elements) {
			const id = el.getAttribute("data-id");
			if (!id) continue;
			domIds.push(id);
			this.#domElements.set(id, el);
			const extracted = extractMessage(el);
			if (extracted) this.#snapshots.set(id, extracted);
		}

		// Preserve any selected messages that Chat virtualized out of the DOM.
		const domSet = new Set(domIds);
		const missingSelected: TranscriptMessage[] = [];
		for (const id of this.#state.selectedIds) {
			if (!domSet.has(id)) {
				const snap = this.#snapshots.get(id);
				if (snap) missingSelected.push(snap);
			}
		}

		if (missingSelected.length === 0) {
			this.#orderedIds = domIds;
			return;
		}

		const combined = [...domIds];
		for (const snap of missingSelected) {
			const ts = snap.timestamp ?? 0;
			const insertAt = combined.findIndex((existingId) => {
				const existingTs = this.#snapshots.get(existingId)?.timestamp;
				return existingTs !== undefined && existingTs > ts;
			});
			if (insertAt === -1) combined.push(snap.id);
			else combined.splice(insertAt, 0, snap.id);
		}
		this.#orderedIds = combined;
	}

	#messageIdFromTarget(target: EventTarget | null): string | undefined {
		if (!(target instanceof Element)) return undefined;
		const msg = target.closest<HTMLElement>(MESSAGE_SELECTOR);
		if (!msg) return undefined;
		const id = msg.getAttribute("data-id");
		return id && this.#domElements.get(id) === msg ? id : undefined;
	}

	#cancelAutoClose() {
		if (this.#closeTimer !== undefined) {
			clearTimeout(this.#closeTimer);
			this.#closeTimer = undefined;
		}
		this.#copied = false;
	}

	#onContainerClick = (event: MouseEvent) => {
		if (event.button !== 0) return;
		const id = this.#messageIdFromTarget(event.target);
		if (!id) return;
		// Keep Chat from opening links, profiles, or message actions while picking.
		event.preventDefault();
		event.stopPropagation();
		this.#cancelAutoClose();
		this.#scanDom();
		this.#state = applyMessageClick(this.#orderedIds, this.#state, id, {
			shiftKey: event.shiftKey,
		});
		// Don't immediately show a "click to remove" preview on the message just clicked.
		this.#suppressPreviewForId = id;
		this.#render();
		this.#hydrateSelectedReactions();
	};

	#onPointerMove = (event: PointerEvent) => {
		const id = this.#messageIdFromTarget(event.target);
		if (id !== this.#suppressPreviewForId) {
			this.#suppressPreviewForId = undefined;
		}
		if (id === this.#hoveredId && event.shiftKey === this.#shiftDown) return;
		this.#hoveredId = id;
		this.#shiftDown = event.shiftKey;
		this.#render();
	};

	#onPointerLeave = () => {
		this.#suppressPreviewForId = undefined;
		if (this.#hoveredId === undefined) return;
		this.#hoveredId = undefined;
		this.#render();
	};

	#onKeyDown = (event: KeyboardEvent) => {
		if (event.key === "Shift") {
			if (!this.#shiftDown) {
				this.#shiftDown = true;
				if (this.#hoveredId) this.#render();
			}
			return;
		}
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			this.destroy();
			return;
		}

		const fromDock = event.target === this.#host;
		const target = event.target;
		const inTextField =
			target instanceof HTMLElement &&
			(target.isContentEditable || target.matches("input, textarea"));
		if (inTextField) return;

		if (
			(event.key === "p" || event.key === "P") &&
			!event.metaKey &&
			!event.ctrlKey &&
			!event.altKey
		) {
			event.preventDefault();
			event.stopPropagation();
			this.#togglePreview();
			return;
		}

		if (
			event.key === "Enter" &&
			!fromDock &&
			!event.metaKey &&
			!event.ctrlKey &&
			!event.altKey &&
			this.#state.selectedIds.size > 0
		) {
			event.preventDefault();
			event.stopPropagation();
			void this.#copy();
			return;
		}

		const isCopyShortcut =
			event.key.toLowerCase() === "c" &&
			(event.metaKey || event.ctrlKey) &&
			!event.altKey &&
			!event.shiftKey;
		if (isCopyShortcut && this.#state.selectedIds.size > 0) {
			// Let the user copy an explicit text selection inside the preview pane.
			const shadowSelection =
				"getSelection" in this.#shadow
					? (
							this.#shadow as ShadowRoot & {
								getSelection?: () => Selection | null;
							}
						).getSelection?.()
					: null;
			const selectedText =
				shadowSelection?.toString() || window.getSelection()?.toString() || "";
			if (!selectedText) {
				event.preventDefault();
				event.stopPropagation();
				void this.#copy();
			}
		}
	};

	#onKeyUp = (event: KeyboardEvent) => {
		if (event.key === "Shift" && this.#shiftDown) {
			this.#shiftDown = false;
			if (this.#hoveredId) this.#render();
		}
	};

	#onLayoutChange = () => {
		this.#render();
	};

	#onNavigate = () => {
		this.destroy();
	};

	#togglePreview = () => {
		this.#cancelAutoClose();
		this.#previewOpen = !this.#previewOpen;
		this.#render();
	};

	#toggleOption = (key: keyof FormatOptions) => {
		this.#cancelAutoClose();
		this.#options = { ...this.#options, [key]: !this.#options[key] };
		saveOptions(this.#options);
		this.#render();
		if (key === "includeReactions" && this.#options.includeReactions) {
			this.#hydrateSelectedReactions();
		}
	};

	#selectToLatest = () => {
		this.#cancelAutoClose();
		this.#scanDom();
		this.#state = selectToLatest(this.#orderedIds, this.#state);
		this.#render();
		this.#hydrateSelectedReactions();
	};

	#selectAll = () => {
		this.#cancelAutoClose();
		this.#scanDom();
		this.#state = selectAllMessages(this.#orderedIds);
		this.#render();
		this.#hydrateSelectedReactions();
	};

	#hydrateSelectedReactions(): Promise<void> {
		if (!this.#options.includeReactions || this.#destroyed) {
			return Promise.resolve();
		}
		const selectedElements: HTMLElement[] = [];
		for (const id of this.#state.selectedIds) {
			const el = this.#domElements.get(id);
			if (el) selectedElements.push(el);
		}
		if (selectedElements.length === 0) return Promise.resolve();

		const task = hydrateReactions(selectedElements).then((changed) => {
			if (!changed || this.#destroyed) return;
			this.#scanDom();
			this.#render();
		});
		this.#hydration = task;
		return task;
	}

	#selectedMessages(): TranscriptMessage[] {
		const selected: TranscriptMessage[] = [];
		for (const id of this.#orderedIds) {
			if (!this.#state.selectedIds.has(id)) continue;
			const message = this.#snapshots.get(id);
			if (message) selected.push(message);
		}
		return selected;
	}

	#copy = async () => {
		this.#scanDom();
		if (this.#options.includeReactions) {
			await (this.#hydration ?? this.#hydrateSelectedReactions());
			if (this.#destroyed) return;
			this.#scanDom();
		}
		const messages = this.#selectedMessages();
		if (messages.length === 0) return;
		const text = formatTranscript(
			messages,
			extractContext(this.#container),
			this.#options,
		);
		await navigator.clipboard.writeText(text);
		this.#copied = true;
		this.#render();
		clearTimeout(this.#closeTimer);
		this.#closeTimer = setTimeout(() => this.destroy(), 800);
	};

	#applyDomHighlights(visuals: ReturnType<typeof computeVisualStates>) {
		for (const [id, el] of this.#domElements) {
			el.setAttribute(ITEM_ATTR, "true");
			const v = visuals.get(id);
			if (v?.selected) {
				el.setAttribute(STATE_ATTR, "selected");
				if (v.pos) el.setAttribute(POS_ATTR, v.pos);
				else el.removeAttribute(POS_ATTR);
				if (v.edge) el.setAttribute(EDGE_ATTR, v.edge);
				else el.removeAttribute(EDGE_ATTR);
			} else {
				el.removeAttribute(STATE_ATTR);
				el.removeAttribute(POS_ATTR);
				el.removeAttribute(EDGE_ATTR);
			}

			if (v?.preview) el.setAttribute(PREVIEW_ATTR, v.preview);
			else el.removeAttribute(PREVIEW_ATTR);
		}
	}

	#clearDomHighlights() {
		this.#container.removeAttribute(ACTIVE_ATTR);
		this.#container.style.removeProperty(PREVIEW_INSET_VAR);
		if (this.#splitHost) {
			this.#splitHost.parent.removeAttribute(SPLIT_ATTR);
			this.#splitHost.column.removeAttribute(SPLIT_ACTIVE_ATTR);
		}
		for (const el of this.#container.querySelectorAll(
			`[${ITEM_ATTR}], [${STATE_ATTR}], [${POS_ATTR}], [${EDGE_ATTR}], [${PREVIEW_ATTR}]`,
		)) {
			el.removeAttribute(ITEM_ATTR);
			el.removeAttribute(STATE_ATTR);
			el.removeAttribute(POS_ATTR);
			el.removeAttribute(EDGE_ATTR);
			el.removeAttribute(PREVIEW_ATTR);
		}
	}

	#render() {
		const previewHoverId =
			this.#hoveredId === this.#suppressPreviewForId
				? undefined
				: this.#hoveredId;
		const preview = computeHoverPreview(
			this.#orderedIds,
			this.#state,
			previewHoverId,
			{ shiftKey: this.#shiftDown },
		);
		const visuals = computeVisualStates(this.#orderedIds, this.#state, preview);
		this.#applyDomHighlights(visuals);

		const messages = this.#selectedMessages();
		const formattedText = formatTranscript(
			messages,
			extractContext(this.#container),
			this.#options,
		);
		const summary = summarizeSelection(messages, formattedText);
		const layout = computeTranscriptLayout(
			this.#container.getBoundingClientRect(),
			{ width: window.innerWidth, height: window.innerHeight },
			this.#previewOpen,
		);
		this.#container.style.setProperty(
			PREVIEW_INSET_VAR,
			`${layout.contentRightInset}px`,
		);

		flushSync(() => {
			this.#root.render(
				<TranscriptDock
					layout={layout}
					summary={summary}
					preview={preview}
					formattedText={formattedText}
					previewOpen={this.#previewOpen}
					copied={this.#copied}
					options={this.#options}
					totalLoaded={this.#orderedIds.length}
					onTogglePreview={this.#togglePreview}
					onToggleOption={this.#toggleOption}
					onSelectToLatest={this.#selectToLatest}
					onSelectAll={this.#selectAll}
					onCopy={() => void this.#copy()}
					onClose={() => this.destroy()}
				/>,
			);
		});
	}

	destroy() {
		this.#destroyed = true;
		this.#cancelAutoClose();
		if (this.#rafSync !== undefined) {
			cancelAnimationFrame(this.#rafSync);
			this.#rafSync = undefined;
		}
		this.#mutationObserver.disconnect();
		this.#resizeObserver.disconnect();
		this.#container.removeEventListener("click", this.#onContainerClick, {
			capture: true,
		});
		this.#container.removeEventListener("pointermove", this.#onPointerMove);
		this.#container.removeEventListener("pointerleave", this.#onPointerLeave);
		window.removeEventListener("keydown", this.#onKeyDown, { capture: true });
		window.removeEventListener("keyup", this.#onKeyUp, { capture: true });
		window.removeEventListener("resize", this.#onLayoutChange);
		navigation.removeEventListener("currententrychange", this.#onNavigate);
		this.#clearDomHighlights();
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
			(sheet) => sheet !== this.#pageSheet,
		);
		this.#root.unmount();
		this.#host.remove();
		this.#onDestroy();
	}
}

let activeSession: TranscriptSession | undefined;

export function startTranscriptSelection(message: HTMLElement) {
	activeSession?.destroy();
	activeSession = new TranscriptSession(message, () => {
		activeSession = undefined;
	});
}

export function isTranscriptSelectionActive(): boolean {
	return activeSession !== undefined;
}
