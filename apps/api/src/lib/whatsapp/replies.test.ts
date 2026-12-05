import { beforeEach, describe, expect, it, vi } from "vitest";

const threadRows = vi.hoisted(() => ({ current: [] as unknown[] }));
const sendTextMessage = vi.hoisted(() => vi.fn());

vi.mock("@ansa/db", () => {
	// biome-ignore lint/suspicious/noExplicitAny: query-builder double
	const query: any = {};
	for (const method of ["select", "from", "innerJoin", "where", "limit"]) {
		query[method] = () => query;
	}
	// biome-ignore lint/suspicious/noThenProperty: a Drizzle query is awaitable
	query.then = (ok: never, err: never) => Promise.resolve(threadRows.current).then(ok, err);
	return { getDb: () => query, eq: vi.fn(), whatsappNumbers: {}, whatsappThreads: {} };
});
vi.mock("./graph-client", async (importOriginal) => ({
	...(await importOriginal<typeof import("./graph-client")>()),
	sendTextMessage,
}));

import { WhatsAppGraphError } from "./graph-client";
import { deliverWhatsAppReply, isReplyWindowOpen, splitMessageBody } from "./replies";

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

describe("deliverWhatsAppReply", () => {
	const thread = {
		customerAddressKind: "user_id",
		customerAddress: "US.13491208655302741918",
		phoneNumberId: "106540352242922",
		accessToken: "token",
	};

	beforeEach(() => {
		vi.clearAllMocks();
		sendTextMessage.mockResolvedValue(undefined);
		threadRows.current = [{ ...thread, lastInboundAt: new Date() }];
	});

	it("sends to the customer's address", async () => {
		expect(await deliverWhatsAppReply("conversation-1", "On its way")).toEqual({ ok: true });
		expect(sendTextMessage).toHaveBeenCalledWith(
			"106540352242922",
			"token",
			{ kind: "user_id", address: "US.13491208655302741918" },
			"On its way",
		);
	});

	it("reports a conversation without a connected number", async () => {
		threadRows.current = [];
		expect(await deliverWhatsAppReply("conversation-1", "Hi")).toEqual({
			ok: false,
			reason: "not_connected",
		});
	});

	it("refuses after the 24-hour window without calling Meta", async () => {
		threadRows.current = [{ ...thread, lastInboundAt: new Date(Date.now() - 25 * HOUR_MS) }];
		expect(await deliverWhatsAppReply("conversation-1", "Hi")).toEqual({
			ok: false,
			reason: "window_closed",
		});
		expect(sendTextMessage).not.toHaveBeenCalled();
	});

	it("treats Meta's re-engagement error as a closed window", async () => {
		sendTextMessage.mockRejectedValue(new WhatsAppGraphError("Re-engagement message", 131047, 400));
		expect(await deliverWhatsAppReply("conversation-1", "Hi")).toEqual({
			ok: false,
			reason: "window_closed",
		});
	});

	it("reports any other Meta error as a failed send", async () => {
		sendTextMessage.mockRejectedValue(new WhatsAppGraphError("Rate limit hit", 130429, 400));
		expect(await deliverWhatsAppReply("conversation-1", "Hi")).toEqual({
			ok: false,
			reason: "send_failed",
		});
	});
});
