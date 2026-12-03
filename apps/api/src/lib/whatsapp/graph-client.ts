import type { WhatsAppCustomerAddressKind } from "@ansa/db";
import { z } from "zod";

const GRAPH_API_URL = "https://graph.facebook.com/v26.0";

export type WhatsAppRecipient = { kind: WhatsAppCustomerAddressKind; address: string };

export interface WhatsAppPhoneNumber {
	displayPhoneNumber: string;
	verifiedName: string;
}

export class WhatsAppGraphError extends Error {
	constructor(
		message: string,
		readonly code: number | null,
		readonly httpStatus: number,
	) {
		super(message);
		this.name = "WhatsAppGraphError";
	}
}

const graphErrorSchema = z.object({
	error: z.object({
		code: z.number(),
		message: z.string(),
		error_data: z.object({ details: z.string() }).optional(),
	}),
});

const phoneNumberSchema = z.object({
	display_phone_number: z.string(),
	verified_name: z.string(),
});

const subscribeSchema = z.object({ success: z.literal(true) });

async function readGraphError(response: Response): Promise<WhatsAppGraphError> {
	const body: unknown = await response.json().catch(() => null);
	const parsed = graphErrorSchema.safeParse(body);
	if (!parsed.success) {
		return new WhatsAppGraphError(`Graph API returned ${response.status}`, null, response.status);
	}

	const { code, message, error_data } = parsed.data.error;
	const fullMessage = error_data?.details ? `${message} (${error_data.details})` : message;
	return new WhatsAppGraphError(fullMessage, code, response.status);
}

async function graphRequest<T>(
	path: string,
	accessToken: string,
	schema: z.ZodType<T>,
	body?: Record<string, unknown>,
): Promise<T> {
	const response = await fetch(`${GRAPH_API_URL}/${path}`, {
		method: body ? "POST" : "GET",
		headers: {
			Authorization: `Bearer ${accessToken}`,
			...(body && { "Content-Type": "application/json" }),
		},
		body: body ? JSON.stringify(body) : undefined,
	});

	if (!response.ok) {
		throw await readGraphError(response);
	}

	const parsed = schema.safeParse(await response.json());
	if (!parsed.success) {
		throw new WhatsAppGraphError("Unexpected Graph API response", null, response.status);
	}

	return parsed.data;
}

export async function fetchPhoneNumber(
	phoneNumberId: string,
	accessToken: string,
): Promise<WhatsAppPhoneNumber> {
	const number = await graphRequest(
		`${phoneNumberId}?fields=display_phone_number,verified_name`,
		accessToken,
		phoneNumberSchema,
	);

	return { displayPhoneNumber: number.display_phone_number, verifiedName: number.verified_name };
}

export async function subscribeAppToBusinessAccount(
	businessAccountId: string,
	accessToken: string,
): Promise<void> {
	await graphRequest(`${businessAccountId}/subscribed_apps`, accessToken, subscribeSchema, {});
}

/** Users with a WhatsApp username have no phone number, so they are addressed by `recipient`. */
export async function sendTextMessage(
	phoneNumberId: string,
	accessToken: string,
	recipient: WhatsAppRecipient,
	body: string,
): Promise<void> {
	const addressField = recipient.kind === "phone" ? "to" : "recipient";

	await graphRequest(`${phoneNumberId}/messages`, accessToken, z.unknown(), {
		messaging_product: "whatsapp",
		recipient_type: "individual",
		[addressField]: recipient.address,
		type: "text",
		text: { body },
	});
}
