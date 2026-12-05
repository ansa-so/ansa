import {
	type Agent,
	agents,
	and,
	chatMessages,
	conversations,
	eq,
	escalations,
	getDb,
	inArray,
	sql,
	type WhatsAppChannelSettings,
	type WhatsAppNumberRow,
	whatsappChannelSettings,
	whatsappInboundMessages,
	whatsappNumbers,
	whatsappThreads,
} from "@ansa/db";
import { generateKnowledgeReply } from "../knowledge-reply";
import { LocalUsageProvider } from "../usage";
import { sendWhatsAppText } from "./replies";
import type { InboundTextMessage } from "./webhook-payload";

const ACTIVE_ESCALATION_STATUSES = ["open", "assigned", "in_progress", "waiting_on_customer"];
const PLAIN_TEXT_STYLE =
	"Reply in plain text without markdown formatting, since WhatsApp does not render it";

export interface RecordedInboundMessage {
	message: InboundTextMessage;
	conversationId: string;
	number: Pick<WhatsAppNumberRow, "phoneNumberId" | "accessToken">;
	agent: Agent;
	settings: WhatsAppChannelSettings;
}

type Transaction = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

function customerMetadata(message: InboundTextMessage): Record<string, string> {
	const metadata: Record<string, string> = {};
	if (message.senderName) {
		metadata.name = message.senderName;
	}
	if (message.sender.kind === "phone") {
		metadata.phone = message.sender.address;
	}
	return metadata;
}

async function findOrCreateThread(
	tx: Transaction,
	whatsappNumberId: string,
	agentId: string,
	message: InboundTextMessage,
): Promise<{ id: string; conversationId: string }> {
	const [thread] = await tx
		.select({ id: whatsappThreads.id, conversationId: whatsappThreads.conversationId })
		.from(whatsappThreads)
		.where(
			and(
				eq(whatsappThreads.whatsappNumberId, whatsappNumberId),
				eq(whatsappThreads.customerAddressKind, message.sender.kind),
				eq(whatsappThreads.customerAddress, message.sender.address),
			),
		)
		.limit(1);

	if (thread) {
		return thread;
	}

	const [conversation] = await tx
		.insert(conversations)
		.values({
			agentId,
			title: message.senderName ?? message.sender.address,
			channel: "whatsapp",
			visitorId: message.sender.address,
			userMetadata: customerMetadata(message),
		})
		.returning({ id: conversations.id });

	const [created] = await tx
		.insert(whatsappThreads)
		.values({
			whatsappNumberId,
			customerAddressKind: message.sender.kind,
			customerAddress: message.sender.address,
			conversationId: conversation.id,
			lastInboundAt: message.sentAt,
		})
		.returning({ id: whatsappThreads.id, conversationId: whatsappThreads.conversationId });

	return created;
}

/**
 * Save a customer message to its conversation, once per WhatsApp message id.
 * Returns null when the number is not connected, the channel is off, or the message was
 * already recorded. Database errors propagate so the webhook answers non-200 and Meta retries.
 */
export async function recordInboundMessage(
	message: InboundTextMessage,
): Promise<RecordedInboundMessage | null> {
	return getDb().transaction(async (tx) => {
		const [route] = await tx
			.select({ number: whatsappNumbers, agent: agents, settings: whatsappChannelSettings })
			.from(whatsappNumbers)
			.innerJoin(agents, eq(whatsappNumbers.agentId, agents.id))
			.leftJoin(whatsappChannelSettings, eq(whatsappChannelSettings.agentId, agents.id))
			.where(eq(whatsappNumbers.phoneNumberId, message.phoneNumberId))
			.limit(1);

		if (!route?.settings?.enabled) {
			return null;
		}

		const claimed = await tx
			.insert(whatsappInboundMessages)
			.values({ messageId: message.messageId, whatsappNumberId: route.number.id })
			.onConflictDoNothing()
			.returning({ messageId: whatsappInboundMessages.messageId });

		if (claimed.length === 0) {
			return null;
		}

		const thread = await findOrCreateThread(tx, route.number.id, route.agent.id, message);

		await tx
			.update(whatsappThreads)
			.set({
				lastInboundAt: sql`greatest(${whatsappThreads.lastInboundAt}, ${message.sentAt.toISOString()}::timestamp)`,
				updatedAt: new Date(),
			})
			.where(eq(whatsappThreads.id, thread.id));

		await tx.insert(chatMessages).values({
			conversationId: thread.conversationId,
			role: "user",
			content: message.body,
		});

		await tx
			.update(conversations)
			.set({
				lastActivityAt: new Date(),
				status: sql`CASE WHEN ${conversations.status} IN ('pending', 'resolved', 'closed') THEN 'open' ELSE ${conversations.status} END`,
			})
			.where(eq(conversations.id, thread.conversationId));

		return {
			message,
			conversationId: thread.conversationId,
			number: route.number,
			agent: route.agent,
			settings: route.settings,
		};
	});
}

/** True when an escalation is open, after resuming one that was waiting on the customer. */
async function resumeActiveEscalation(conversationId: string): Promise<boolean> {
	const db = getDb();
	const [escalation] = await db
		.select({ id: escalations.id, status: escalations.status })
		.from(escalations)
		.where(
			and(
				eq(escalations.conversationId, conversationId),
				inArray(escalations.status, ACTIVE_ESCALATION_STATUSES),
			),
		)
		.limit(1);

	if (!escalation) {
		return false;
	}

	if (escalation.status === "waiting_on_customer") {
		await db
			.update(escalations)
			.set({ status: "in_progress", updatedAt: new Date() })
			.where(eq(escalations.id, escalation.id));
	}

	return true;
}

async function trySend(recorded: RecordedInboundMessage, text: string): Promise<boolean> {
	try {
		await sendWhatsAppText(recorded.number, recorded.message.sender, text);
		return true;
	} catch (error) {
		console.error("[whatsapp] Failed to send AI reply:", error);
		return false;
	}
}

/** Answer a recorded message from the knowledge base. Runs after the webhook has returned. */
export async function replyToInboundMessage(recorded: RecordedInboundMessage): Promise<void> {
	const { agent, settings, conversationId, message } = recorded;
	if (!agent.aiEnabled) {
		return;
	}

	if (await resumeActiveEscalation(conversationId)) {
		return;
	}

	const db = getDb();
	const usageProvider = new LocalUsageProvider();
	const usage = await usageProvider.canSendMessage(agent.userId);
	if (!usage.allowed) {
		await db
			.update(conversations)
			.set({ needsAttention: true })
			.where(eq(conversations.id, conversationId));
		return;
	}

	const reply = await generateKnowledgeReply({
		agent,
		conversationId,
		question: message.body,
		styleGuideline: PLAIN_TEXT_STYLE,
	});

	const isLowConfidence =
		reply.confidenceScore !== null && reply.confidenceScore < settings.confidenceThreshold;
	const shouldHold = isLowConfidence && settings.lowConfidenceAction === "hold";
	const sent = !shouldHold && (await trySend(recorded, reply.text));

	await db.insert(chatMessages).values({
		conversationId,
		role: "assistant",
		content: reply.text,
		confidenceScore: reply.confidenceScore,
		isSent: sent,
	});

	await db
		.update(conversations)
		.set({
			lastActivityAt: new Date(),
			updatedAt: new Date(),
			...(!sent && { needsAttention: true }),
			...(sent && !isLowConfidence && { resolution: "ai_handled" }),
		})
		.where(eq(conversations.id, conversationId));

	await usageProvider.trackMessage(agent.userId, {
		conversationId,
		model: reply.model,
		channel: "whatsapp",
	});
}
