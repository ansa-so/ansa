import { Webhook } from "lucide-react";
import type { WhatsAppNumber } from "@/lib/whatsapp-api";
import { CopyField } from "./copy-field";

interface WebhookSetupCardProps {
	callbackUrl: string;
	numbers: WhatsAppNumber[];
}

export function WebhookSetupCard({ callbackUrl, numbers }: WebhookSetupCardProps) {
	return (
		<div className="bg-white border border-[#D1D1D1] p-6 shadow-sm h-fit">
			<div className="flex items-center gap-2 mb-6 text-[#555]">
				<Webhook size={14} />
				<h3 className="text-xs font-bold tracking-widest uppercase">Webhook Configuration</h3>
			</div>

			{numbers.length === 0 ? (
				<div className="py-8 text-center">
					<div className="w-12 h-12 bg-[#F3F2EE] rounded-full flex items-center justify-center mx-auto mb-4">
						<Webhook size={20} className="text-[#888]" />
					</div>
					<p className="text-[11px] text-[#888] max-w-xs mx-auto">
						Connect a number to get its webhook callback URL and verify token.
					</p>
				</div>
			) : (
				<div className="space-y-5">
					<p className="text-[11px] text-[#555] leading-relaxed">
						In your Meta app, open <strong>WhatsApp &gt; Configuration</strong>, paste these values
						under Webhook, then subscribe to the <code>messages</code> field.
					</p>
					<CopyField label="Callback URL" value={callbackUrl} />
					{numbers.map((number) => (
						<CopyField
							key={number.id}
							label={`Verify token (${number.displayPhoneNumber})`}
							value={number.webhookVerifyToken}
						/>
					))}
				</div>
			)}
		</div>
	);
}
