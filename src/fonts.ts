// A Bun macro, so it runs at build time and only its result is bundled.

import { readFileSync } from "node:fs";
import path from "node:path";

const FONTS = path.join(import.meta.dirname, "../assets/fonts");

const FACES = [
	{ file: "JetBrainsMono-Regular.woff2", weight: 400, style: "normal" },
	{ file: "JetBrainsMono-Italic.woff2", weight: 400, style: "italic" },
	{ file: "JetBrainsMono-Bold.woff2", weight: 700, style: "normal" },
	{ file: "JetBrainsMono-BoldItalic.woff2", weight: 700, style: "italic" },
];

/** `@font-face` rules for JetBrains Mono, with its files inlined as data URLs. */
export function fontFaces() {
	return FACES.map(({ file, weight, style }) => {
		const data = readFileSync(path.join(FONTS, file)).toString("base64");
		return `@font-face {
	font-family: "JetBrains Mono";
	font-weight: ${weight};
	font-style: ${style};
	src: url(data:font/woff2;base64,${data}) format("woff2");
}`;
	}).join("\n");
}
