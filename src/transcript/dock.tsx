import type { FormatOptions, SelectionSummary } from "./format";
import type { TranscriptLayout } from "./layout";
import type { HoverPreview } from "./selection";

// Material Symbols paths (viewBox 0 -960 960 960).
const COPY_PATH =
	"M360-240q-33 0-56.5-23.5T280-320v-480q0-33 23.5-56.5T360-880h360q33 0 56.5 23.5T800-800v480q0 33-23.5 56.5T720-240H360Zm0-80h360v-480H360v480ZM200-80q-33 0-56.5-23.5T120-160v-560h80v560h440v80H200Zm160-240v-480 480Z";
const CHECK_PATH = "M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z";
const PREVIEW_PATH =
	"M480-320q75 0 127.5-52.5T660-500q0-75-52.5-127.5T480-680q-75 0-127.5 52.5T300-500q0 75 52.5 127.5T480-320Zm0-72q-45 0-76.5-31.5T372-500q0-45 31.5-76.5T480-608q45 0 76.5 31.5T588-500q0 45-31.5 76.5T480-392Zm0 192q-146 0-266-81.5T40-500q54-137 174-218.5T480-800q146 0 266 81.5T920-500q-54 137-174 218.5T480-200Z";
const CLOSE_PATH =
	"m256-200-56-56 224-224-224-224 56-56 224 224 224-224 56 56-224 224 224 224-56 56-224-224-224 224Z";

export interface TranscriptDockProps {
	layout: TranscriptLayout;
	summary: SelectionSummary;
	preview: HoverPreview | undefined;
	formattedText: string;
	previewOpen: boolean;
	copied: boolean;
	options: FormatOptions;
	totalLoaded: number;
	onTogglePreview: () => void;
	onToggleOption: (key: keyof FormatOptions) => void;
	onSelectToLatest: () => void;
	onSelectAll: () => void;
	onCopy: () => void;
	onClose: () => void;
}

function SvgIcon({ path }: { path: string }) {
	return (
		<svg className="svg-icon" viewBox="0 -960 960 960" aria-hidden="true">
			<path d={path} />
		</svg>
	);
}

function formatCompactCount(n: number): string {
	if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
	return String(n);
}

export function TranscriptDock({
	layout,
	summary,
	preview,
	formattedText,
	previewOpen,
	copied,
	options,
	totalLoaded,
	onTogglePreview,
	onToggleOption,
	onSelectToLatest,
	onSelectAll,
	onCopy,
	onClose,
}: TranscriptDockProps) {
	const count = summary.messageCount;
	const previewDelta =
		preview && preview.resultingCount !== count
			? preview.resultingCount
			: undefined;

	const metaParts: string[] = [];
	if (count === 0) {
		metaParts.push("Click any message to start");
	} else if (count === 1 && previewDelta === undefined) {
		metaParts.push("Click another message for range");
	} else {
		const people = summary.participants.length;
		metaParts.push(`${people} ${people === 1 ? "person" : "people"}`);
		metaParts.push(`~${formatCompactCount(summary.estimatedTokens)} tok`);
	}
	const fullMetaTitle = [
		...metaParts,
		...(summary.timeSpan ? [summary.timeSpan] : []),
		"Click outside to extend · inside to toggle · Shift+click for range",
	].join(" · ");

	const optionChips: Array<{ key: keyof FormatOptions; label: string }> = [
		{ key: "includeHeader", label: "Header" },
		{ key: "includeTimestamps", label: "Timestamps" },
		{ key: "groupConsecutive", label: "Group" },
		{ key: "includeReactions", label: "Reactions" },
	];

	const previewBox = layout.preview;

	return (
		<>
			{previewOpen && previewBox && (
				<section
					className="preview-card"
					aria-label="Formatted transcript preview"
					style={{
						left: `${previewBox.left}px`,
						width: `${previewBox.width}px`,
						bottom: `${previewBox.bottom}px`,
						...(previewBox.top !== undefined
							? { top: `${previewBox.top}px` }
							: {}),
						...(previewBox.maxHeight !== undefined
							? { maxHeight: `${previewBox.maxHeight}px` }
							: {}),
					}}
				>
					<div className="preview-header">
						<div className="preview-top-row">
							<div className="preview-title-group">
								<span className="preview-title">Transcript preview</span>
								<span className="preview-stats">
									{summary.charCount.toLocaleString()} chars · ~
									{summary.estimatedTokens.toLocaleString()} tok
								</span>
							</div>
							<button
								type="button"
								className="btn ghost icon-only"
								onClick={onTogglePreview}
								aria-label="Hide transcript preview"
								title="Hide preview (P)"
							>
								<SvgIcon path={CLOSE_PATH} />
							</button>
						</div>
						<div className="toggles">
							{optionChips.map(({ key, label }) => (
								<button
									key={key}
									type="button"
									className="chip"
									aria-pressed={options[key]}
									onClick={() => onToggleOption(key)}
								>
									{label}
								</button>
							))}
						</div>
					</div>
					<div className="preview-body">
						{formattedText ? (
							<pre className="preview-pre">{formattedText}</pre>
						) : (
							<div className="preview-empty">
								Select at least one message to preview the transcript.
							</div>
						)}
					</div>
					<div className="preview-footer">
						<span>Click outside to extend · inside to toggle</span>
						<span className="shortcuts">
							<span>
								<kbd>↵</kbd>copy
							</span>
							<span>
								<kbd>Esc</kbd>exit
							</span>
						</span>
					</div>
				</section>
			)}

			<div
				className="dock"
				role="toolbar"
				aria-label="Transcript export selection"
				style={{
					left: `${layout.dock.left}px`,
					width: `${layout.dock.width}px`,
					bottom: `${layout.dock.bottom}px`,
				}}
			>
				<div className="summary">
					<span className="count-pill">
						<span>
							{count} {count === 1 ? "msg" : "msgs"}
						</span>
						{previewDelta !== undefined && (
							<span className="count-delta">→ {previewDelta}</span>
						)}
					</span>
					<span className="meta" title={fullMetaTitle}>
						{metaParts.join(" · ")}
					</span>
				</div>

				<div className="actions">
					<button
						type="button"
						className="btn ghost"
						onClick={onSelectToLatest}
						disabled={totalLoaded === 0}
						title="Extend selection through the newest loaded message"
					>
						To latest
					</button>
					<button
						type="button"
						className="btn ghost"
						onClick={onSelectAll}
						disabled={totalLoaded === 0 || count === totalLoaded}
						title={`Select all ${totalLoaded} loaded messages`}
					>
						All
					</button>

					<span className="divider" aria-hidden="true" />

					<button
						type="button"
						className="btn tonal"
						aria-expanded={previewOpen}
						onClick={onTogglePreview}
						disabled={count === 0 && !previewOpen}
						title="Toggle live transcript preview (P)"
					>
						<SvgIcon path={PREVIEW_PATH} />
						<span>Preview</span>
					</button>

					<button
						type="button"
						className="btn primary"
						onClick={onCopy}
						disabled={count === 0}
						title="Copy formatted transcript to clipboard (Enter)"
					>
						<SvgIcon path={copied ? CHECK_PATH : COPY_PATH} />
						<span>{copied ? "Copied" : "Copy"}</span>
					</button>

					<button
						type="button"
						className="btn ghost icon-only"
						onClick={onClose}
						aria-label="Cancel transcript selection"
						title="Cancel (Esc)"
					>
						<SvgIcon path={CLOSE_PATH} />
					</button>
				</div>
			</div>
		</>
	);
}
