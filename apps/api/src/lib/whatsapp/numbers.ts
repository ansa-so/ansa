import crypto from "node:crypto";
import {
	agents,
	and,
	eq,
	getDb,
	inArray,
	type WhatsAppLowConfidenceAction,
	whatsappChannelSettings,
	whatsappNumbers,
} from "@ansa/db";
import { fetchPhoneNumber, subscribeAppToBusinessAccount } from "./graph-client";

const VERIFY_TOKEN_BYTES = 32;

export interface WhatsAppNumber {
	id: string;
	phoneNumberId: string;
	businessAccountId: string;
	displayPhoneNumber: string;
	verifiedName: string;
	webhookVerifyToken: string;
	createdAt: Date;
}

export interface WhatsAppSettings {
	enabled: boolean;
	confidenceThreshold: number;
	lowConfidenceAction: WhatsAppLowConfidenceAction;
}

export interface ConnectNumberRequest {
	userId: string;
	agentId: string;
	phoneNumberId: string;
	businessAccountId: string;
	accessToken: string;
	appSecret: string;
}

export type ConnectNumberResult =
	| { ok: true; number: WhatsAppNumber }
	| { ok: false; reason: "owned_by_another_account" };

const DEFAULT_SETTINGS: WhatsAppSettings = {
	enabled: false,
	confidenceThreshold: 70,
	lowConfidenceAction: "send",
};

const publicNumberColumns = {
	id: whatsappNumbers.id,
	phoneNumberId: whatsappNumbers.phoneNumberId,
	businessAccountId: whatsappNumbers.businessAccountId,
	displayPhoneNumber: whatsappNumbers.displayPhoneNumber,
	verifiedName: whatsappNumbers.verifiedName,
	webhookVerifyToken: whatsappNumbers.webhookVerifyToken,
	createdAt: whatsappNumbers.createdAt,
};

const settingsColumns = {
	enabled: whatsappChannelSettings.enabled,
	confidenceThreshold: whatsappChannelSettings.confidenceThreshold,
	lowConfidenceAction: whatsappChannelSettings.lowConfidenceAction,
};

export async function isKnownVerifyToken(token: string): Promise<boolean> {
	const [number] = await getDb()
		.select({ id: whatsappNumbers.id })
		.from(whatsappNumbers)
		.where(eq(whatsappNumbers.webhookVerifyToken, token))
		.limit(1);
	return Boolean(number);
}

/** App secrets of the connected numbers among `phoneNumberIds`, keyed by phone number id. */
export async function findAppSecrets(phoneNumberIds: string[]): Promise<Map<string, string>> {
	if (phoneNumberIds.length === 0) {
		return new Map();
	}

	const rows = await getDb()
		.select({ phoneNumberId: whatsappNumbers.phoneNumberId, appSecret: whatsappNumbers.appSecret })
		.from(whatsappNumbers)
		.where(inArray(whatsappNumbers.phoneNumberId, phoneNumberIds));
	return new Map(rows.map((row) => [row.phoneNumberId, row.appSecret]));
}

export async function listNumbers(agentId: string): Promise<WhatsAppNumber[]> {
	return getDb()
		.select(publicNumberColumns)
		.from(whatsappNumbers)
		.where(eq(whatsappNumbers.agentId, agentId))
		.orderBy(whatsappNumbers.createdAt);
}

/**
 * Check the credentials with Meta, subscribe the app to the business account, then save
 * the number. Graph failures throw `WhatsAppGraphError`.
 */
export async function connectNumber(request: ConnectNumberRequest): Promise<ConnectNumberResult> {
	const { userId, agentId, phoneNumberId, businessAccountId, accessToken, appSecret } = request;

	const profile = await fetchPhoneNumber(phoneNumberId, accessToken);
	await subscribeAppToBusinessAccount(businessAccountId, accessToken);

	const db = getDb();
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select({ id: whatsappNumbers.id, ownerId: agents.userId })
			.from(whatsappNumbers)
			.innerJoin(agents, eq(whatsappNumbers.agentId, agents.id))
			.where(eq(whatsappNumbers.phoneNumberId, phoneNumberId))
			.limit(1);

		if (existing && existing.ownerId !== userId) {
			return { ok: false, reason: "owned_by_another_account" } as const;
		}

		const fields = { agentId, businessAccountId, accessToken, appSecret, ...profile };
		const [saved] = existing
			? await tx
					.update(whatsappNumbers)
					.set({ ...fields, updatedAt: new Date() })
					.where(eq(whatsappNumbers.id, existing.id))
					.returning(publicNumberColumns)
			: await tx
					.insert(whatsappNumbers)
					.values({
						...fields,
						phoneNumberId,
						webhookVerifyToken: crypto.randomBytes(VERIFY_TOKEN_BYTES).toString("hex"),
					})
					.returning(publicNumberColumns);

		await tx
			.insert(whatsappChannelSettings)
			.values({ agentId, enabled: true })
			.onConflictDoNothing({ target: whatsappChannelSettings.agentId });

		return { ok: true, number: saved } as const;
	});
}

/** Delete a number the user owns. Returns false when there is no such number. */
export async function disconnectNumber(numberId: string, userId: string): Promise<boolean> {
	const db = getDb();
	const [owned] = await db
		.select({ id: whatsappNumbers.id })
		.from(whatsappNumbers)
		.innerJoin(agents, eq(whatsappNumbers.agentId, agents.id))
		.where(and(eq(whatsappNumbers.id, numberId), eq(agents.userId, userId)))
		.limit(1);

	if (!owned) {
		return false;
	}

	await db.delete(whatsappNumbers).where(eq(whatsappNumbers.id, owned.id));
	return true;
}

export async function getSettings(agentId: string): Promise<WhatsAppSettings> {
	const [settings] = await getDb()
		.select(settingsColumns)
		.from(whatsappChannelSettings)
		.where(eq(whatsappChannelSettings.agentId, agentId))
		.limit(1);
	return settings ?? DEFAULT_SETTINGS;
}

export async function updateSettings(
	agentId: string,
	changes: Partial<WhatsAppSettings>,
): Promise<WhatsAppSettings> {
	const [settings] = await getDb()
		.insert(whatsappChannelSettings)
		.values({ agentId, ...DEFAULT_SETTINGS, ...changes })
		.onConflictDoUpdate({
			target: whatsappChannelSettings.agentId,
			set: { ...changes, updatedAt: new Date() },
		})
		.returning(settingsColumns);
	return settings;
}
