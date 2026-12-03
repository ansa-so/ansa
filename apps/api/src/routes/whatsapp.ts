import { WHATSAPP_LOW_CONFIDENCE_ACTIONS } from "@ansa/db";
import { type Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { verifyMetaWebhookSignature } from "../lib/meta-webhook";
import { requireOwnedAgent, requireUserId } from "../lib/ownership";
import { getEffectivePlanLimits, getUserPlan } from "../lib/plans";
import { WhatsAppGraphError } from "../lib/whatsapp/graph-client";
import { recordInboundMessage, replyToInboundMessage } from "../lib/whatsapp/inbound";
import {
	connectNumber,
	disconnectNumber,
	findAppSecrets,
	getSettings,
	isKnownVerifyToken,
	listNumbers,
	updateSettings,
} from "../lib/whatsapp/numbers";
import { extractInboundTextMessages } from "../lib/whatsapp/webhook-payload";

const whatsappRoute = new Hono();

const metaIdSchema = z.string().regex(/^\d+$/, "Must contain digits only");
const agentQuerySchema = z.object({ agentId: z.uuid() });

const connectNumberSchema = z.object({
	agentId: z.uuid(),
	phoneNumberId: metaIdSchema,
	businessAccountId: metaIdSchema,
	accessToken: z.string().trim().min(1),
	appSecret: z.string().trim().min(1),
});

const updateSettingsSchema = z.object({
	agentId: z.uuid(),
	enabled: z.boolean().optional(),
	confidenceThreshold: z.number().int().min(0).max(100).optional(),
	lowConfidenceAction: z.enum(WHATSAPP_LOW_CONFIDENCE_ACTIONS).optional(),
});

function validationError(c: Context, error: z.ZodError) {
	return c.json({ error: error.issues[0]?.message ?? "Invalid request" }, 400);
}

async function readJson(c: Context): Promise<unknown> {
	return c.req.json().catch(() => null);
}

whatsappRoute.onError((error, c) => {
	if (error instanceof HTTPException) {
		return c.json({ error: error.message }, error.status);
	}
	console.error("[whatsapp] Unhandled error:", error);
	return c.json({ error: "Internal server error" }, 500);
});

whatsappRoute.get("/webhook", async (c) => {
	const mode = c.req.query("hub.mode");
	const token = c.req.query("hub.verify_token");
	const challenge = c.req.query("hub.challenge");

	if (mode !== "subscribe" || !token || !challenge) {
		return c.text("Missing parameters", 400);
	}

	if (!(await isKnownVerifyToken(token))) {
		return c.text("Invalid verify token", 403);
	}

	return c.text(challenge);
});

/**
 * Each number is signed with its own Meta app's secret, so the unverified body is read only
 * to find which numbers it claims to address, and each message is processed only when its
 * number's secret verifies the signature.
 */
whatsappRoute.post("/webhook", async (c) => {
	const rawBody = await c.req.text();
	const signature = c.req.header("x-hub-signature-256");
	if (!signature) {
		return c.text("Missing signature", 403);
	}

	let payload: unknown;
	try {
		payload = JSON.parse(rawBody);
	} catch {
		return c.text("OK", 200);
	}

	const messages = extractInboundTextMessages(payload);
	const appSecrets = await findAppSecrets([...new Set(messages.map((m) => m.phoneNumberId))]);
	if (appSecrets.size === 0) {
		return c.text("OK", 200);
	}

	const verifiedNumbers = new Set(
		[...appSecrets]
			.filter(([, appSecret]) => verifyMetaWebhookSignature(rawBody, signature, appSecret))
			.map(([phoneNumberId]) => phoneNumberId),
	);
	if (verifiedNumbers.size === 0) {
		return c.text("Invalid signature", 403);
	}

	for (const message of messages) {
		if (!verifiedNumbers.has(message.phoneNumberId)) {
			continue;
		}

		const recorded = await recordInboundMessage(message);
		if (!recorded) {
			continue;
		}

		replyToInboundMessage(recorded).catch((error) => {
			console.error("[whatsapp] Failed to reply to message:", message.messageId, error);
		});
	}

	return c.text("OK", 200);
});

whatsappRoute.get("/numbers", async (c) => {
	const userId = requireUserId(c);
	const query = agentQuerySchema.safeParse(c.req.query());
	if (!query.success) {
		return validationError(c, query.error);
	}

	await requireOwnedAgent(query.data.agentId, userId);

	const apiUrl = process.env.API_URL || "http://localhost:3001";
	return c.json({
		numbers: await listNumbers(query.data.agentId),
		webhookCallbackUrl: `${apiUrl}/whatsapp/webhook`,
	});
});

whatsappRoute.post("/numbers", async (c) => {
	const userId = requireUserId(c);
	const body = connectNumberSchema.safeParse(await readJson(c));
	if (!body.success) {
		return validationError(c, body.error);
	}

	await requireOwnedAgent(body.data.agentId, userId);

	const { planId } = await getUserPlan(userId);
	if (!getEffectivePlanLimits(planId).hasWhatsAppChannel) {
		return c.json({ error: "WhatsApp is not available on your plan" }, 403);
	}

	try {
		const result = await connectNumber({ userId, ...body.data });
		if (!result.ok) {
			return c.json({ error: "This WhatsApp number is connected to another account" }, 409);
		}
		return c.json({ number: result.number }, 201);
	} catch (error) {
		if (error instanceof WhatsAppGraphError) {
			return c.json({ error: `Meta rejected the credentials: ${error.message}` }, 422);
		}
		throw error;
	}
});

whatsappRoute.delete("/numbers/:numberId", async (c) => {
	const userId = requireUserId(c);
	const numberId = z.uuid().safeParse(c.req.param("numberId"));
	if (!numberId.success || !(await disconnectNumber(numberId.data, userId))) {
		return c.json({ error: "WhatsApp number not found" }, 404);
	}

	return c.json({ success: true });
});

whatsappRoute.get("/settings", async (c) => {
	const userId = requireUserId(c);
	const query = agentQuerySchema.safeParse(c.req.query());
	if (!query.success) {
		return validationError(c, query.error);
	}

	await requireOwnedAgent(query.data.agentId, userId);
	return c.json(await getSettings(query.data.agentId));
});

whatsappRoute.put("/settings", async (c) => {
	const userId = requireUserId(c);
	const body = updateSettingsSchema.safeParse(await readJson(c));
	if (!body.success) {
		return validationError(c, body.error);
	}

	const { agentId, ...changes } = body.data;
	await requireOwnedAgent(agentId, userId);
	return c.json(await updateSettings(agentId, changes));
});

export { whatsappRoute };
