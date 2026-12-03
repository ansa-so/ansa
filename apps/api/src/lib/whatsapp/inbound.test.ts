import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The db double answers each select and insert from per-table fixtures and records every
 * write, so a test reads what the service saved instead of how it queried.
 */
const dbMock = vi.hoisted(() => {
	const selectRows = new Map<string, unknown[]>();
	const insertRows = new Map<string, unknown[]>();
	const writes: Array<{ op: "insert" | "update"; table: string; data: unknown }> = [];
	const nameOf = (table: unknown) => (table as { __table: string }).__table;

	function chain(resolve: () => unknown[]) {
		// biome-ignore lint/suspicious/noExplicitAny: query-builder double
		const self: any = {};
		for (const method of [
			"from",
			"innerJoin",
			"leftJoin",
			"where",
			"orderBy",
			"limit",
			"onConflictDoNothing",
			"returning",
		]) {
			self[method] = () => self;
		}
		// biome-ignore lint/suspicious/noThenProperty: a Drizzle query is awaitable
		self.then = (ok: never, err: never) => Promise.resolve().then(resolve).then(ok, err);
		return self;
	}

	const db = {
		select: () => {
			let table = "";
			const query = chain(() => selectRows.get(table) ?? []);
			query.from = (t: unknown) => {
				table = nameOf(t);
				return query;
			};
			return query;
		},
		insert: (t: unknown) => {
			const query = chain(() => insertRows.get(nameOf(t)) ?? []);
			query.values = (data: unknown) => {
				writes.push({ op: "insert", table: nameOf(t), data });
				return query;
			};
			return query;
		},
		update: (t: unknown) => {
			const query = chain(() => []);
			query.set = (data: unknown) => {
				writes.push({ op: "update", table: nameOf(t), data });
				return query;
			};
			return query;
		},
		transaction: (run: (tx: unknown) => unknown) => run(db),
	};

	return {
		db,
		writes,
		selectRows,
		insertRows,
		reset() {
			selectRows.clear();
			insertRows.clear();
			writes.length = 0;
		},
		writesTo: (table: string, op: "insert" | "update") =>
			writes.filter((write) => write.table === table && write.op === op).map((w) => w.data),
	};
});

const generateKnowledgeReply = vi.hoisted(() => vi.fn());
const sendTextMessage = vi.hoisted(() => vi.fn());
const usage = vi.hoisted(() => ({
	canSendMessage: vi.fn(),
	trackMessage: vi.fn(),
}));

vi.mock("@ansa/db", () => {
	const table = (name: string) => ({ __table: name });
	return {
		getDb: () => dbMock.db,
		agents: table("agents"),
		chatMessages: table("chatMessages"),
		conversations: table("conversations"),
		escalations: table("escalations"),
		whatsappChannelSettings: table("whatsappChannelSettings"),
		whatsappInboundMessages: table("whatsappInboundMessages"),
		whatsappNumbers: table("whatsappNumbers"),
		whatsappThreads: table("whatsappThreads"),
		and: vi.fn(),
		eq: vi.fn(),
		inArray: vi.fn(),
		sql: vi.fn(),
	};
});

vi.mock("../knowledge-reply", () => ({ generateKnowledgeReply }));
vi.mock("../usage", () => ({
	LocalUsageProvider: class {
		canSendMessage = usage.canSendMessage;
		trackMessage = usage.trackMessage;
	},
}));
vi.mock("./graph-client", async (importOriginal) => ({
	...(await importOriginal<typeof import("./graph-client")>()),
	sendTextMessage,
}));

import {
	type RecordedInboundMessage,
	recordInboundMessage,
	replyToInboundMessage,
} from "./inbound";
import type { InboundTextMessage } from "./webhook-payload";

const message: InboundTextMessage = {
	messageId: "wamid.1",
	phoneNumberId: "106540352242922",
	sender: { kind: "phone", address: "16505551234" },
	senderName: "Sheena Nelson",
	body: "Do you ship to Canada?",
	sentAt: new Date("2026-12-03T10:00:00Z"),
};

const agent = { id: "agent-1", userId: "owner-1", aiEnabled: true };
const number = { id: "number-1", phoneNumberId: message.phoneNumberId, accessToken: "token" };
const settings = { enabled: true, confidenceThreshold: 70, lowConfidenceAction: "send" };

function connectNumber(overrides: Partial<typeof settings> = {}) {
	dbMock.selectRows.set("whatsappNumbers", [
		{ number, agent, settings: { ...settings, ...overrides } },
	]);
	dbMock.insertRows.set("whatsappInboundMessages", [{ messageId: message.messageId }]);
	dbMock.insertRows.set("conversations", [{ id: "conversation-new" }]);
	dbMock.insertRows.set("whatsappThreads", [
		{ id: "thread-new", conversationId: "conversation-new" },
	]);
}

function recorded(overrides: Partial<typeof settings> = {}): RecordedInboundMessage {
	return {
		message,
		conversationId: "conversation-1",
		number,
		agent,
		settings: { ...settings, ...overrides },
	} as unknown as RecordedInboundMessage;
}

beforeEach(() => {
	vi.clearAllMocks();
	dbMock.reset();
	usage.canSendMessage.mockResolvedValue({ allowed: true });
	sendTextMessage.mockResolvedValue(undefined);
});

describe("recordInboundMessage", () => {
	it("ignores a message for a number nobody connected", async () => {
		expect(await recordInboundMessage(message)).toBeNull();
		expect(dbMock.writes).toEqual([]);
	});

	it("ignores a message when the agent turned WhatsApp off", async () => {
		connectNumber({ enabled: false });
		expect(await recordInboundMessage(message)).toBeNull();
		expect(dbMock.writes).toEqual([]);
	});

	it("records a retried message only once", async () => {
		connectNumber();
		dbMock.insertRows.set("whatsappInboundMessages", []);

		expect(await recordInboundMessage(message)).toBeNull();
		expect(dbMock.writesTo("chatMessages", "insert")).toEqual([]);
		expect(dbMock.writesTo("conversations", "insert")).toEqual([]);
	});

	it("opens a conversation for a new customer and saves the message", async () => {
		connectNumber();

		const result = await recordInboundMessage(message);

		expect(result?.conversationId).toBe("conversation-new");
		expect(dbMock.writesTo("conversations", "insert")).toEqual([
			{
				agentId: "agent-1",
				title: "Sheena Nelson",
				channel: "whatsapp",
				visitorId: "16505551234",
				userMetadata: { name: "Sheena Nelson", phone: "16505551234" },
			},
		]);
		expect(dbMock.writesTo("chatMessages", "insert")).toEqual([
			{ conversationId: "conversation-new", role: "user", content: "Do you ship to Canada?" },
		]);
	});

	it("adds the message to the customer's existing conversation", async () => {
		connectNumber();
		dbMock.selectRows.set("whatsappThreads", [
			{ id: "thread-1", conversationId: "conversation-1" },
		]);

		const result = await recordInboundMessage(message);

		expect(result?.conversationId).toBe("conversation-1");
		expect(dbMock.writesTo("conversations", "insert")).toEqual([]);
		expect(dbMock.writesTo("chatMessages", "insert")).toEqual([
			{ conversationId: "conversation-1", role: "user", content: "Do you ship to Canada?" },
		]);
	});
});

describe("replyToInboundMessage", () => {
	function answer(confidenceScore: number | null) {
		generateKnowledgeReply.mockResolvedValue({
			text: "Yes, we ship to Canada.",
			confidenceScore,
			model: "claude-sonnet-5-5",
		});
	}

	it("sends a confident answer and marks the conversation handled by AI", async () => {
		answer(90);

		await replyToInboundMessage(recorded());

		expect(sendTextMessage).toHaveBeenCalledWith(
			message.phoneNumberId,
			"token",
			message.sender,
			"Yes, we ship to Canada.",
		);
		expect(dbMock.writesTo("chatMessages", "insert")).toEqual([
			expect.objectContaining({ role: "assistant", confidenceScore: 90, isSent: true }),
		]);
		const [update] = dbMock.writesTo("conversations", "update");
		expect(update).toMatchObject({ resolution: "ai_handled" });
		expect(update).not.toHaveProperty("needsAttention");
		expect(usage.trackMessage).toHaveBeenCalledWith("owner-1", {
			conversationId: "conversation-1",
			model: "claude-sonnet-5-5",
			channel: "whatsapp",
		});
	});

	it("holds a low-confidence draft for a human when the action is hold", async () => {
		answer(40);

		await replyToInboundMessage(recorded({ lowConfidenceAction: "hold" }));

		expect(sendTextMessage).not.toHaveBeenCalled();
		expect(dbMock.writesTo("chatMessages", "insert")).toEqual([
			expect.objectContaining({ confidenceScore: 40, isSent: false }),
		]);
		const [update] = dbMock.writesTo("conversations", "update");
		expect(update).toMatchObject({ needsAttention: true });
		expect(update).not.toHaveProperty("resolution");
	});

	it("sends a low-confidence answer when the action is send, without resolving", async () => {
		answer(40);

		await replyToInboundMessage(recorded());

		expect(sendTextMessage).toHaveBeenCalledOnce();
		const [update] = dbMock.writesTo("conversations", "update");
		expect(update).not.toHaveProperty("resolution");
		expect(update).not.toHaveProperty("needsAttention");
	});

	it("keeps the answer as unsent and flags the conversation when Meta rejects it", async () => {
		answer(90);
		sendTextMessage.mockRejectedValue(new Error("Graph API returned 500"));

		await replyToInboundMessage(recorded());

		expect(dbMock.writesTo("chatMessages", "insert")).toEqual([
			expect.objectContaining({ isSent: false }),
		]);
		const [update] = dbMock.writesTo("conversations", "update");
		expect(update).toMatchObject({ needsAttention: true });
		expect(update).not.toHaveProperty("resolution");
	});

	it("leaves an escalated conversation to the human and resumes a waiting escalation", async () => {
		dbMock.selectRows.set("escalations", [{ id: "escalation-1", status: "waiting_on_customer" }]);

		await replyToInboundMessage(recorded());

		expect(generateKnowledgeReply).not.toHaveBeenCalled();
		expect(dbMock.writesTo("escalations", "update")).toEqual([
			expect.objectContaining({ status: "in_progress" }),
		]);
	});

	it("flags the conversation instead of answering when the owner is out of messages", async () => {
		usage.canSendMessage.mockResolvedValue({ allowed: false });

		await replyToInboundMessage(recorded());

		expect(generateKnowledgeReply).not.toHaveBeenCalled();
		expect(dbMock.writesTo("conversations", "update")).toEqual([{ needsAttention: true }]);
	});
});
