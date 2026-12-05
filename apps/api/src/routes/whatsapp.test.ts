import crypto from "node:crypto";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { beforeEach, describe, expect, it, vi } from "vitest";

const NUMBER_A = "106540352242922";
const NUMBER_B = "107655329736812";
const APP_SECRETS = new Map([
	[NUMBER_A, "secret-of-number-a"],
	[NUMBER_B, "secret-of-number-b"],
]);
const OWNER = "user-owner";
const AGENT_ID = "6f1c2a52-6d3e-4b8f-9a3c-1d2e3f4a5b6c";

const inbound = vi.hoisted(() => ({
	recordInboundMessage: vi.fn(),
	replyToInboundMessage: vi.fn(),
}));
const numbers = vi.hoisted(() => ({
	connectNumber: vi.fn(),
	disconnectNumber: vi.fn(),
	findAppSecrets: vi.fn(),
	getSettings: vi.fn(),
	isKnownVerifyToken: vi.fn(),
	listNumbers: vi.fn(),
	updateSettings: vi.fn(),
}));
const requireOwnedAgent = vi.hoisted(() => vi.fn());

vi.mock("@ansa/db", () => ({ WHATSAPP_LOW_CONFIDENCE_ACTIONS: ["send", "hold"] }));
vi.mock("../lib/whatsapp/inbound", () => inbound);
vi.mock("../lib/whatsapp/numbers", () => numbers);
vi.mock("../lib/plans", () => ({
	getUserPlan: async () => ({ planId: "growth" }),
	getEffectivePlanLimits: () => ({ hasWhatsAppChannel: true }),
}));
vi.mock("../lib/ownership", async (importOriginal) => ({
	...(await importOriginal<typeof import("../lib/ownership")>()),
	requireOwnedAgent,
}));

import { WhatsAppGraphError } from "../lib/whatsapp/graph-client";
import { whatsappRoute } from "./whatsapp";

function mount(user: { id: string } | null = { id: OWNER }) {
	const app = new Hono<{ Variables: { user: { id: string } | null } }>();
	app.use("/*", async (c, next) => {
		c.set("user", user);
		await next();
	});
	app.route("/whatsapp", whatsappRoute);
	return app;
}

function textMessagePayload(messages: Array<{ id: string; phoneNumberId?: string }>) {
	return JSON.stringify({
		object: "whatsapp_business_account",
		entry: [
			{
				id: "102290129340398",
				changes: messages.map(({ id, phoneNumberId = NUMBER_A }) => ({
					field: "messages",
					value: {
						metadata: { phone_number_id: phoneNumberId },
						messages: [
							{
								from: "16505551234",
								id,
								timestamp: "1749416383",
								type: "text",
								text: { body: "Hello" },
							},
						],
					},
				})),
			},
		],
	});
}

function postWebhook(body: string, secret = APP_SECRETS.get(NUMBER_A) ?? "") {
	const signature = crypto.createHmac("sha256", secret).update(body).digest("hex");
	return mount(null).request("/whatsapp/webhook", {
		method: "POST",
		headers: { "x-hub-signature-256": `sha256=${signature}` },
		body,
	});
}

function recordedIds() {
	return inbound.recordInboundMessage.mock.calls.map(([message]) => message.messageId);
}

function postNumber(body: Record<string, unknown>) {
	return mount().request("/whatsapp/numbers", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			agentId: AGENT_ID,
			phoneNumberId: NUMBER_A,
			businessAccountId: "102290129340398",
			accessToken: "EAAG",
			appSecret: "number-app-secret",
			...body,
		}),
	});
}

beforeEach(() => {
	vi.clearAllMocks();
	numbers.findAppSecrets.mockImplementation(
		async (ids: string[]) =>
			new Map([...APP_SECRETS].filter(([phoneNumberId]) => ids.includes(phoneNumberId))),
	);
	inbound.replyToInboundMessage.mockResolvedValue(undefined);
	requireOwnedAgent.mockResolvedValue(undefined);
});

describe("GET /whatsapp/webhook", () => {
	it("echoes the challenge for a known verify token", async () => {
		numbers.isKnownVerifyToken.mockResolvedValue(true);
		const res = await mount(null).request(
			"/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=abc&hub.challenge=1158201444",
		);
		expect(res.status).toBe(200);
		expect(await res.text()).toBe("1158201444");
	});

	it("rejects an unknown verify token", async () => {
		numbers.isKnownVerifyToken.mockResolvedValue(false);
		const res = await mount(null).request(
			"/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=abc&hub.challenge=1",
		);
		expect(res.status).toBe(403);
	});

	it("rejects a request with a missing hub parameter", async () => {
		const res = await mount(null).request("/whatsapp/webhook?hub.mode=subscribe");
		expect(res.status).toBe(400);
	});
});

describe("POST /whatsapp/webhook", () => {
	it("processes a message signed with its number's app secret", async () => {
		const res = await postWebhook(textMessagePayload([{ id: "wamid.1" }]));
		expect(res.status).toBe(200);
		expect(recordedIds()).toEqual(["wamid.1"]);
	});

	it("rejects a body signed with another number's app secret", async () => {
		const body = textMessagePayload([{ id: "wamid.1" }]);
		const res = await postWebhook(body, APP_SECRETS.get(NUMBER_B));
		expect(res.status).toBe(403);
		expect(inbound.recordInboundMessage).not.toHaveBeenCalled();
	});

	it("processes only the messages whose number's secret verified", async () => {
		const body = textMessagePayload([
			{ id: "wamid.a", phoneNumberId: NUMBER_A },
			{ id: "wamid.b", phoneNumberId: NUMBER_B },
		]);
		const res = await postWebhook(body, APP_SECRETS.get(NUMBER_B));
		expect(res.status).toBe(200);
		expect(recordedIds()).toEqual(["wamid.b"]);
	});

	it("acknowledges a message for an unknown number without processing it", async () => {
		const body = textMessagePayload([{ id: "wamid.1", phoneNumberId: "999" }]);
		const res = await postWebhook(body, "any-secret");
		expect(res.status).toBe(200);
		expect(inbound.recordInboundMessage).not.toHaveBeenCalled();
	});

	it("rejects a request without a signature", async () => {
		const res = await mount(null).request("/whatsapp/webhook", {
			method: "POST",
			body: textMessagePayload([{ id: "wamid.1" }]),
		});
		expect(res.status).toBe(403);
		expect(inbound.recordInboundMessage).not.toHaveBeenCalled();
	});

	it("replies only to messages recorded for the first time", async () => {
		const recorded = { conversationId: "conversation-1" };
		inbound.recordInboundMessage.mockResolvedValueOnce(recorded).mockResolvedValueOnce(null);

		const res = await postWebhook(
			textMessagePayload([{ id: "wamid.new" }, { id: "wamid.duplicate" }]),
		);

		expect(res.status).toBe(200);
		expect(inbound.recordInboundMessage).toHaveBeenCalledTimes(2);
		expect(inbound.replyToInboundMessage).toHaveBeenCalledExactlyOnceWith(recorded);
	});

	it("answers 200 before the reply finishes, and survives a failed reply", async () => {
		inbound.recordInboundMessage.mockResolvedValue({ conversationId: "conversation-1" });
		inbound.replyToInboundMessage.mockReturnValue(new Promise(() => {}));
		expect((await postWebhook(textMessagePayload([{ id: "wamid.1" }]))).status).toBe(200);

		inbound.replyToInboundMessage.mockRejectedValue(new Error("LLM down"));
		expect((await postWebhook(textMessagePayload([{ id: "wamid.2" }]))).status).toBe(200);
	});

	it("answers non-200 when recording fails, so Meta retries", async () => {
		inbound.recordInboundMessage.mockRejectedValue(new Error("connection refused"));
		const res = await postWebhook(textMessagePayload([{ id: "wamid.1" }]));
		expect(res.status).toBe(500);
	});

	it("acknowledges a body that is not JSON, since a retry cannot fix it", async () => {
		const res = await postWebhook("not json");
		expect(res.status).toBe(200);
		expect(inbound.recordInboundMessage).not.toHaveBeenCalled();
	});
});

describe("POST /whatsapp/numbers", () => {
	it("hides an agent the caller does not own behind a JSON 404", async () => {
		requireOwnedAgent.mockRejectedValue(new HTTPException(404, { message: "Agent not found" }));
		const res = await postNumber({});
		expect(res.status).toBe(404);
		expect(await res.json()).toEqual({ error: "Agent not found" });
		expect(numbers.connectNumber).not.toHaveBeenCalled();
	});

	it("rejects a phone number id that is not numeric", async () => {
		const res = await postNumber({ phoneNumberId: "../me" });
		expect(res.status).toBe(400);
		expect(numbers.connectNumber).not.toHaveBeenCalled();
	});

	it("reports Meta's reason when it rejects the credentials", async () => {
		numbers.connectNumber.mockRejectedValue(
			new WhatsAppGraphError("Invalid OAuth access token", 190, 401),
		);
		const res = await postNumber({});
		expect(res.status).toBe(422);
		const body = (await res.json()) as { error: string };
		expect(body.error).toContain("Invalid OAuth access token");
	});

	it("refuses a number connected to another account", async () => {
		numbers.connectNumber.mockResolvedValue({ ok: false, reason: "owned_by_another_account" });
		const res = await postNumber({});
		expect(res.status).toBe(409);
	});

	it("rejects an anonymous caller", async () => {
		const res = await mount(null).request("/whatsapp/numbers", { method: "POST", body: "{}" });
		expect(res.status).toBe(401);
	});
});
