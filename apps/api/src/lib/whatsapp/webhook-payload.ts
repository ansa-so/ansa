import { z } from "zod";
import type { WhatsAppRecipient } from "./graph-client";

const MILLISECONDS_PER_SECOND = 1000;

export interface InboundTextMessage {
	messageId: string;
	phoneNumberId: string;
	sender: WhatsAppRecipient;
	senderName: string | null;
	body: string;
	sentAt: Date;
}

const contactSchema = z.object({
	wa_id: z.string().optional(),
	user_id: z.string().optional(),
	profile: z.object({ name: z.string().optional() }).optional(),
});

const messageSchema = z.object({
	id: z.string(),
	type: z.string(),
	timestamp: z.string().regex(/^\d+$/),
	from: z.string().optional(),
	from_user_id: z.string().optional(),
	text: z.object({ body: z.string() }).optional(),
});

const changeValueSchema = z.object({
	metadata: z.object({ phone_number_id: z.string() }),
	contacts: z.array(contactSchema).optional(),
	messages: z.array(messageSchema).optional(),
});

const webhookPayloadSchema = z.object({
	object: z.literal("whatsapp_business_account"),
	entry: z.array(
		z.object({
			changes: z.array(z.object({ field: z.string(), value: z.unknown() })),
		}),
	),
});

type Contact = z.infer<typeof contactSchema>;
type Message = z.infer<typeof messageSchema>;

function senderOf(message: Message): WhatsAppRecipient | null {
	if (message.from) {
		return { kind: "phone", address: message.from };
	}
	if (message.from_user_id) {
		return { kind: "user_id", address: message.from_user_id };
	}
	return null;
}

function senderNameOf(contacts: Contact[], sender: WhatsAppRecipient): string | null {
	const contact = contacts.find((candidate) =>
		sender.kind === "phone"
			? candidate.wa_id === sender.address
			: candidate.user_id === sender.address,
	);
	return contact?.profile?.name || null;
}

function toInboundTextMessage(
	message: Message,
	phoneNumberId: string,
	contacts: Contact[],
): InboundTextMessage | null {
	if (message.type !== "text" || !message.text?.body) {
		return null;
	}

	const sender = senderOf(message);
	if (!sender) {
		return null;
	}

	return {
		messageId: message.id,
		phoneNumberId,
		sender,
		senderName: senderNameOf(contacts, sender),
		body: message.text.body,
		sentAt: new Date(Number(message.timestamp) * MILLISECONDS_PER_SECOND),
	};
}

/** Text messages in a Meta webhook payload. Status events and other message types are skipped. */
export function extractInboundTextMessages(payload: unknown): InboundTextMessage[] {
	const parsed = webhookPayloadSchema.safeParse(payload);
	if (!parsed.success) {
		return [];
	}

	const inbound: InboundTextMessage[] = [];
	for (const entry of parsed.data.entry) {
		for (const change of entry.changes) {
			if (change.field !== "messages") {
				continue;
			}

			const value = changeValueSchema.safeParse(change.value);
			if (!value.success) {
				continue;
			}

			const { metadata, contacts = [], messages = [] } = value.data;
			for (const message of messages) {
				const text = toInboundTextMessage(message, metadata.phone_number_id, contacts);
				if (text) {
					inbound.push(text);
				}
			}
		}
	}

	return inbound;
}
