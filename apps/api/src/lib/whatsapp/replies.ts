import { eq, getDb, type WhatsAppNumberRow, whatsappNumbers, whatsappThreads } from "@ansa/db";
import { sendTextMessage, WhatsAppGraphError, type WhatsAppRecipient } from "./graph-client";

const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_MESSAGE_BODY_LENGTH = 4096;
const REENGAGEMENT_REQUIRED_ERROR_CODE = 131047;

export type ReplyFailureReason = "not_connected" | "window_closed" | "send_failed";

export type ReplyDelivery = { ok: true } | { ok: false; reason: ReplyFailureReason };

export const WHATSAPP_REPLY_ERRORS = {
	window_closed: {
		status: 409,
		message:
			"The 24-hour WhatsApp reply window has closed. You can reply once the customer messages again.",
	},
	not_connected: {
		status: 409,
		message: "This conversation is no longer linked to a connected WhatsApp number.",
	},
	send_failed: {
		status: 502,
		message: "WhatsApp did not accept the message. Try again.",
	},
} as const satisfies Record<ReplyFailureReason, { status: number; message: string }>;

export function isReplyWindowOpen(lastInboundAt: Date, now: Date): boolean {
	return now.getTime() - lastInboundAt.getTime() < REPLY_WINDOW_MS;
}

function isHighSurrogate(text: string, index: number): boolean {
	const code = text.charCodeAt(index);
	return code >= 0xd800 && code <= 0xdbff;
}

function findChunkEnd(text: string, maxLength: number): number {
	const window = text.slice(0, maxLength + 1);
	const lastBreak = Math.max(window.lastIndexOf("\n"), window.lastIndexOf(" "));
	if (lastBreak > 0) {
		return lastBreak;
	}

	return isHighSurrogate(text, maxLength - 1) ? maxLength - 1 : maxLength;
}

/** Split text into WhatsApp-sized chunks, breaking on whitespace when there is any. */
export function splitMessageBody(body: string, maxLength = MAX_MESSAGE_BODY_LENGTH): string[] {
	const chunks: string[] = [];
	let rest = body.trim();

	while (rest.length > maxLength) {
		const end = findChunkEnd(rest, maxLength);
		chunks.push(rest.slice(0, end).trimEnd());
		rest = rest.slice(end).trimStart();
	}

	if (rest) {
		chunks.push(rest);
	}

	return chunks;
}

/** Send a reply as one or more messages. Throws on the first chunk Meta rejects. */
export async function sendWhatsAppText(
	number: Pick<WhatsAppNumberRow, "phoneNumberId" | "accessToken">,
	recipient: WhatsAppRecipient,
	text: string,
): Promise<void> {
	for (const chunk of splitMessageBody(text)) {
		await sendTextMessage(number.phoneNumberId, number.accessToken, recipient, chunk);
	}
}

/** Send a human reply from the inbox to the customer of a WhatsApp conversation. */
export async function deliverWhatsAppReply(
	conversationId: string,
	text: string,
): Promise<ReplyDelivery> {
	const db = getDb();
	const [thread] = await db
		.select({
			customerAddressKind: whatsappThreads.customerAddressKind,
			customerAddress: whatsappThreads.customerAddress,
			lastInboundAt: whatsappThreads.lastInboundAt,
			phoneNumberId: whatsappNumbers.phoneNumberId,
			accessToken: whatsappNumbers.accessToken,
		})
		.from(whatsappThreads)
		.innerJoin(whatsappNumbers, eq(whatsappThreads.whatsappNumberId, whatsappNumbers.id))
		.where(eq(whatsappThreads.conversationId, conversationId))
		.limit(1);

	if (!thread) {
		return { ok: false, reason: "not_connected" };
	}

	if (!isReplyWindowOpen(thread.lastInboundAt, new Date())) {
		return { ok: false, reason: "window_closed" };
	}

	const recipient = { kind: thread.customerAddressKind, address: thread.customerAddress };
	try {
		await sendWhatsAppText(thread, recipient, text);
		return { ok: true };
	} catch (error) {
		console.error("[whatsapp] Failed to send human reply:", error);
		if (error instanceof WhatsAppGraphError && error.code === REENGAGEMENT_REQUIRED_ERROR_CODE) {
			return { ok: false, reason: "window_closed" };
		}
		return { ok: false, reason: "send_failed" };
	}
}
