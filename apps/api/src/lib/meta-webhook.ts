import crypto from "node:crypto";

/** Check Meta's `X-Hub-Signature-256` header against the raw request body. */
export function verifyMetaWebhookSignature(
	rawBody: string,
	signatureHeader: string,
	appSecret: string | undefined,
): boolean {
	if (!appSecret || !signatureHeader) {
		return false;
	}

	const expectedSignature = crypto.createHmac("sha256", appSecret).update(rawBody).digest("hex");
	const providedSignature = signatureHeader.replace("sha256=", "");

	try {
		return crypto.timingSafeEqual(Buffer.from(expectedSignature), Buffer.from(providedSignature));
	} catch {
		return false;
	}
}
