import { type Agent, and, chatMessages, desc, eq, getDb, inArray } from "@ansa/db";
import { AI_QUALITY_TIERS, type AIQuality } from "@ansa/types";
import { getPersonaSystemPrompt } from "@ansa/utils";
import { streamChat } from "./llm";
import { resolveTierToModel } from "./models";
import { vectorClient } from "./vector";

const HISTORY_LIMIT = 20;
const MAX_REPLY_TOKENS = 2048;

export interface KnowledgeReplyRequest {
	agent: Pick<Agent, "id" | "persona" | "systemPrompt" | "aiQuality" | "temperature">;
	conversationId: string;
	question: string;
	styleGuideline: string;
}

export interface KnowledgeReply {
	text: string;
	confidenceScore: number | null;
	model: string;
}

function buildSystemPrompt(basePrompt: string, contextDocs: string[], styleGuideline: string) {
	const now = new Date();
	let prompt = `${basePrompt}\n\n## Current Date & Time\nToday is ${now.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}. The current time is ${now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", timeZoneName: "short" })}. Use this to calculate any relative dates (e.g., "in a week", "tomorrow", "next Monday").`;

	if (contextDocs.length > 0) {
		prompt += `\n\n## Relevant Knowledge Base Context\n\nUse the following information to help answer questions:\n\n${contextDocs.join("\n\n---\n\n")}`;
	}

	prompt += `\n\n## Important Guidelines
- Be helpful, accurate, and concise
- If you don't know something, say so honestly
- ${styleGuideline}`;

	return prompt;
}

async function loadRecentHistory(conversationId: string) {
	const db = getDb();
	const rows = await db
		.select({ role: chatMessages.role, content: chatMessages.content })
		.from(chatMessages)
		.where(
			and(
				eq(chatMessages.conversationId, conversationId),
				inArray(chatMessages.role, ["user", "assistant"]),
				eq(chatMessages.isSent, true),
			),
		)
		.orderBy(desc(chatMessages.createdAt))
		.limit(HISTORY_LIMIT);

	return rows.reverse().map((row) => ({
		role: row.role as "user" | "assistant",
		content: row.content,
	}));
}

/**
 * Answer the latest customer message in a conversation from the agent's knowledge base.
 * The question must already be saved in the conversation; it is read back as history.
 */
export async function generateKnowledgeReply(
	request: KnowledgeReplyRequest,
): Promise<KnowledgeReply> {
	const { agent, conversationId, question, styleGuideline } = request;

	const [history, search] = await Promise.all([
		loadRecentHistory(conversationId),
		vectorClient.search(question, agent.id),
	]);

	const scores = search.results.map((result) => result.score);
	const confidenceScore = scores.length > 0 ? Math.round(Math.max(...scores) * 100) : null;

	const systemPrompt = buildSystemPrompt(
		getPersonaSystemPrompt(agent.persona, agent.systemPrompt),
		search.results.map((result) => result.content),
		styleGuideline,
	);

	const tier = (agent.aiQuality as AIQuality) || AI_QUALITY_TIERS.BALANCED;
	const model = resolveTierToModel(tier);

	let text = "";
	let streamError: string | undefined;
	await streamChat(
		{
			model,
			maxTokens: MAX_REPLY_TOKENS,
			temperature: agent.temperature / 100,
			system: systemPrompt,
			messages: history,
		},
		async (event) => {
			if (event.type === "text_delta" && event.text) {
				text += event.text;
			}
			if (event.type === "error") {
				streamError = event.error;
			}
		},
	);

	if (streamError) {
		throw new Error(`Knowledge reply failed: ${streamError}`);
	}

	const trimmed = text.trim();
	if (!trimmed) {
		throw new Error("Knowledge reply was empty");
	}

	return { text: trimmed, confidenceScore, model };
}
