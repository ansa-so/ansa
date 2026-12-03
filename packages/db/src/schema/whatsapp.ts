import {
	boolean,
	index,
	integer,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { agents, conversations } from "../schema";

export const WHATSAPP_LOW_CONFIDENCE_ACTIONS = ["send", "hold"] as const;
export const WHATSAPP_CUSTOMER_ADDRESS_KINDS = ["phone", "user_id"] as const;

export type WhatsAppLowConfidenceAction = (typeof WHATSAPP_LOW_CONFIDENCE_ACTIONS)[number];
export type WhatsAppCustomerAddressKind = (typeof WHATSAPP_CUSTOMER_ADDRESS_KINDS)[number];

export const whatsappChannelSettings = pgTable("whatsapp_channel_settings", {
	id: uuid("id").primaryKey().defaultRandom(),
	agentId: uuid("agent_id")
		.notNull()
		.unique()
		.references(() => agents.id, { onDelete: "cascade" }),
	enabled: boolean("enabled").notNull().default(true),
	confidenceThreshold: integer("confidence_threshold").notNull().default(70),
	lowConfidenceAction: text("low_confidence_action", { enum: WHATSAPP_LOW_CONFIDENCE_ACTIONS })
		.notNull()
		.default("send"),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type WhatsAppChannelSettings = typeof whatsappChannelSettings.$inferSelect;

export const whatsappNumbers = pgTable(
	"whatsapp_numbers",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		agentId: uuid("agent_id")
			.notNull()
			.references(() => agents.id, { onDelete: "cascade" }),
		phoneNumberId: text("phone_number_id").notNull().unique(),
		businessAccountId: text("business_account_id").notNull(),
		displayPhoneNumber: text("display_phone_number").notNull(),
		verifiedName: text("verified_name").notNull(),
		accessToken: text("access_token").notNull(),
		appSecret: text("app_secret").notNull(),
		webhookVerifyToken: text("webhook_verify_token").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [index("whatsapp_numbers_agent_idx").on(table.agentId)],
);

export type WhatsAppNumberRow = typeof whatsappNumbers.$inferSelect;

export const whatsappThreads = pgTable(
	"whatsapp_threads",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		whatsappNumberId: uuid("whatsapp_number_id")
			.notNull()
			.references(() => whatsappNumbers.id, { onDelete: "cascade" }),
		customerAddressKind: text("customer_address_kind", {
			enum: WHATSAPP_CUSTOMER_ADDRESS_KINDS,
		}).notNull(),
		customerAddress: text("customer_address").notNull(),
		conversationId: uuid("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		lastInboundAt: timestamp("last_inbound_at").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("whatsapp_threads_number_customer_idx").on(
			table.whatsappNumberId,
			table.customerAddressKind,
			table.customerAddress,
		),
		index("whatsapp_threads_conversation_idx").on(table.conversationId),
	],
);

export type WhatsAppThread = typeof whatsappThreads.$inferSelect;

export const whatsappInboundMessages = pgTable("whatsapp_inbound_messages", {
	messageId: text("message_id").primaryKey(),
	whatsappNumberId: uuid("whatsapp_number_id")
		.notNull()
		.references(() => whatsappNumbers.id, { onDelete: "cascade" }),
	receivedAt: timestamp("received_at").defaultNow().notNull(),
});
