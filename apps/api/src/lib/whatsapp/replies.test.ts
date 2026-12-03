import { describe, expect, it } from "vitest";
import { isReplyWindowOpen, splitMessageBody } from "./replies";

const HOUR_MS = 60 * 60 * 1000;

describe("isReplyWindowOpen", () => {
	const lastInboundAt = new Date("2026-12-01T10:00:00Z");

	it("is open just before 24 hours have passed", () => {
		const now = new Date(lastInboundAt.getTime() + 24 * HOUR_MS - 1);
		expect(isReplyWindowOpen(lastInboundAt, now)).toBe(true);
	});

	it("is closed once 24 hours have passed", () => {
		const now = new Date(lastInboundAt.getTime() + 24 * HOUR_MS);
		expect(isReplyWindowOpen(lastInboundAt, now)).toBe(false);
	});
});

describe("splitMessageBody", () => {
	it("keeps a body at the limit in one message", () => {
		expect(splitMessageBody("a".repeat(10), 10)).toEqual(["a".repeat(10)]);
	});

	it("breaks on the last whitespace before the limit", () => {
		expect(splitMessageBody("one two three", 10)).toEqual(["one two", "three"]);
	});

	it("breaks on a newline", () => {
		expect(splitMessageBody("first line\nsecond", 12)).toEqual(["first line", "second"]);
	});

	it("cuts a word with no whitespace at the limit", () => {
		expect(splitMessageBody("a".repeat(25), 10)).toEqual([
			"a".repeat(10),
			"a".repeat(10),
			"a".repeat(5),
		]);
	});

	it("does not cut an emoji in half", () => {
		const chunks = splitMessageBody(`${"a".repeat(9)}😀b`, 10);
		expect(chunks).toEqual(["a".repeat(9), "😀b"]);
	});

	it("keeps every chunk within WhatsApp's 4096 character limit by default", () => {
		const body = "word ".repeat(2000);
		const chunks = splitMessageBody(body);
		expect(chunks.length).toBe(3);
		expect(chunks.every((chunk) => chunk.length <= 4096)).toBe(true);
		expect(chunks.join(" ")).toBe(body.trim());
	});

	it("returns nothing for a blank body", () => {
		expect(splitMessageBody("  \n ")).toEqual([]);
	});
});
