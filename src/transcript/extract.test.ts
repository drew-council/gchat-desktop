import { describe, expect, test } from "bun:test";
import { formatLink } from "./extract";

describe("formatLink", () => {
	test("formats custom hyperlink labels as Markdown links", () => {
		expect(
			formatLink(
				"here",
				"https://github.com/sheerhealth/sheer/blob/main/file.go#L144",
			),
		).toBe(
			"[here](https://github.com/sheerhealth/sheer/blob/main/file.go#L144)",
		);
	});

	test("unwraps Google redirect URLs on custom labels and bare URLs", () => {
		expect(
			formatLink(
				"design doc",
				"https://www.google.com/url?q=https://docs.google.com/document/d/abc&sa=D",
			),
		).toBe("[design doc](https://docs.google.com/document/d/abc)");

		expect(
			formatLink(
				"https://docs.google.com/document/d/abc",
				"https://www.google.com/url?q=https://docs.google.com/document/d/abc&sa=D",
			),
		).toBe("https://docs.google.com/document/d/abc");
	});

	test("keeps bare, scheme-omitted, and truncated URLs as plain URLs", () => {
		expect(
			formatLink("https://example.com/path", "https://example.com/path"),
		).toBe("https://example.com/path");
		expect(formatLink("example.com/path", "https://example.com/path")).toBe(
			"https://example.com/path",
		);
		expect(
			formatLink(
				"https://example.com/very/long...",
				"https://example.com/very/long/path/here",
			),
		).toBe("https://example.com/very/long/path/here");
	});

	test("does not mistake a short custom label ending in ellipsis for a truncated URL", () => {
		expect(formatLink("here...", "https://example.com/here/doc")).toBe(
			"[here...](https://example.com/here/doc)",
		);
	});

	test("handles mailto links cleanly", () => {
		expect(formatLink("a@example.com", "mailto:a@example.com")).toBe(
			"a@example.com",
		);
		expect(formatLink("email Alice", "mailto:a@example.com")).toBe(
			"[email Alice](mailto:a@example.com)",
		);
	});
});
