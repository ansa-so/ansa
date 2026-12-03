import { API_BASE, apiFetch } from "@/lib/api";

export const WHATSAPP_LOW_CONFIDENCE_ACTIONS = ["send", "hold"] as const;

export type WhatsAppLowConfidenceAction = (typeof WHATSAPP_LOW_CONFIDENCE_ACTIONS)[number];

export interface WhatsAppNumber {
	id: string;
	phoneNumberId: string;
	businessAccountId: string;
	displayPhoneNumber: string;
	verifiedName: string;
	webhookVerifyToken: string;
	createdAt: string;
}

export interface WhatsAppNumberList {
	numbers: WhatsAppNumber[];
	webhookCallbackUrl: string;
}

export interface WhatsAppSettings {
	enabled: boolean;
	confidenceThreshold: number;
	lowConfidenceAction: WhatsAppLowConfidenceAction;
}

export interface WhatsAppNumberCredentials {
	phoneNumberId: string;
	businessAccountId: string;
	accessToken: string;
	appSecret: string;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

async function requestWhatsApp<T>(path: string, init: RequestInit, fallbackError: string) {
	const response = await apiFetch(`${API_BASE}/whatsapp${path}`, init);
	if (response.ok) {
		return (await response.json()) as T;
	}

	const body: unknown = await response.json().catch(() => null);
	const serverError =
		body && typeof body === "object" && "error" in body && typeof body.error === "string"
			? body.error
			: null;
	throw new Error(serverError ?? fallbackError);
}

export function getWhatsAppNumbers(agentId: string) {
	return requestWhatsApp<WhatsAppNumberList>(
		`/numbers?agentId=${encodeURIComponent(agentId)}`,
		{},
		"Failed to load WhatsApp numbers",
	);
}

export async function connectWhatsAppNumber(
	agentId: string,
	credentials: WhatsAppNumberCredentials,
) {
	const { number } = await requestWhatsApp<{ number: WhatsAppNumber }>(
		"/numbers",
		{ method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ agentId, ...credentials }) },
		"Failed to connect WhatsApp number",
	);
	return number;
}

export async function disconnectWhatsAppNumber(numberId: string) {
	await requestWhatsApp<{ success: true }>(
		`/numbers/${encodeURIComponent(numberId)}`,
		{ method: "DELETE" },
		"Failed to disconnect WhatsApp number",
	);
}

export function getWhatsAppSettings(agentId: string) {
	return requestWhatsApp<WhatsAppSettings>(
		`/settings?agentId=${encodeURIComponent(agentId)}`,
		{},
		"Failed to load WhatsApp settings",
	);
}

export function updateWhatsAppSettings(agentId: string, settings: Partial<WhatsAppSettings>) {
	return requestWhatsApp<WhatsAppSettings>(
		"/settings",
		{ method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ agentId, ...settings }) },
		"Failed to save WhatsApp settings",
	);
}
