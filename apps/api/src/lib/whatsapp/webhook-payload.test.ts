import { describe, expect, it } from "vitest";
import { extractInboundTextMessages } from "./webhook-payload";

const PHONE_NUMBER_ID = "106540352242922";

function payloadWith(value: Record<string, unknown>, field = "messages") {
	return {
		object: "whatsapp_business_account",
		entry: [
			{
				id: "102290129340398",
				changes: [
					{
						field,
						value: {
							messaging_product: "whatsapp",
							metadata: { display_phone_number: "15550783881", phone_number_id: PHONE_NUMBER_ID },
							...value,
						},
					},
				],
			},
		],
	};
}

describe("extractInboundTextMessages", () => {
	it("extracts a text message sent from a phone number", () => {
		const payload = payloadWith({
			contacts: [{ profile: { name: "Sheena Nelson" }, wa_id: "16505551234" }],
			messages: [
				{
					from: "16505551234",
					id: "wamid.HBgLMTY1MDM4Nzk0MzkVAgASGBQzQTRBNjU5OUFFRTAzODEwMTQ0RgA=",
					timestamp: "1749416383",
					type: "text",
					text: { body: "Does it come in another color?" },
				},
			],
		});

		expect(extractInboundTextMessages(payload)).toEqual([
			{
				messageId: "wamid.HBgLMTY1MDM4Nzk0MzkVAgASGBQzQTRBNjU5OUFFRTAzODEwMTQ0RgA=",
				phoneNumberId: PHONE_NUMBER_ID,
				sender: { kind: "phone", address: "16505551234" },
				senderName: "Sheena Nelson",
				body: "Does it come in another color?",
				sentAt: new Date(1749416383 * 1000),
			},
		]);
	});

	it("addresses a username user by from_user_id when from is absent", () => {
		const payload = payloadWith({
			contacts: [{ profile: { name: "Pablo" }, user_id: "US.13491208655302741918" }],
			messages: [
				{
					from_user_id: "US.13491208655302741918",
					id: "wamid.user",
					timestamp: "1749416383",
					type: "text",
					text: { body: "Hi" },
				},
			],
		});

		const [message] = extractInboundTextMessages(payload);
		expect(message.sender).toEqual({ kind: "user_id", address: "US.13491208655302741918" });
		expect(message.senderName).toBe("Pablo");
	});

	it("ignores status events", () => {
		const payload = payloadWith({
			statuses: [
				{
					id: "wamid.status",
					status: "delivered",
					timestamp: "1749416383",
					recipient_id: "16505551234",
				},
			],
		});

		expect(extractInboundTextMessages(payload)).toEqual([]);
	});

	it("ignores non-text messages and keeps the text ones beside them", () => {
		const payload = payloadWith({
			messages: [
				{
					from: "16505551234",
					id: "wamid.image",
					timestamp: "1749416383",
					type: "image",
					image: { id: "1003383421387256", mime_type: "image/jpeg" },
				},
				{
					from: "16505551234",
					id: "wamid.text",
					timestamp: "1749416384",
					type: "text",
					text: { body: "Here is the photo" },
				},
			],
		});

		const messages = extractInboundTextMessages(payload);
		expect(messages.map((message) => message.messageId)).toEqual(["wamid.text"]);
		expect(messages[0].senderName).toBeNull();
	});

	it("ignores changes to fields other than messages", () => {
		const payload = payloadWith({ messages: [] }, "account_update");
		expect(extractInboundTextMessages(payload)).toEqual([]);
	});

	it.each([
		["null", null],
		["a string", "not json"],
		["a Messenger payload", { object: "page", entry: [] }],
		["an entry without changes", { object: "whatsapp_business_account", entry: [{}] }],
	])("returns nothing for %s", (_label, payload) => {
		expect(extractInboundTextMessages(payload)).toEqual([]);
	});
});
