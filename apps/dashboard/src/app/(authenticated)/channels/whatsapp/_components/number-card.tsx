import { Activity, Smartphone, Trash2 } from "lucide-react";
import type { WhatsAppNumber } from "@/lib/whatsapp-api";

interface NumberCardProps {
	number: WhatsAppNumber;
	onDisconnect: (number: WhatsAppNumber) => void;
}

export function NumberCard({ number, onDisconnect }: NumberCardProps) {
	return (
		<div className="border border-[#D1D1D1] bg-white p-5 relative overflow-hidden hover:border-[#1A1A1A] transition-colors">
			<div className="absolute top-0 left-0 w-1 h-full bg-green-500" />

			<div className="flex items-start justify-between gap-3 pl-3 mb-4">
				<div className="flex items-center gap-3 min-w-0">
					<div className="w-10 h-10 shrink-0 bg-[#25D366] text-white flex items-center justify-center rounded-sm shadow-sm">
						<Smartphone size={20} />
					</div>
					<div className="min-w-0">
						<h3 className="font-bold text-sm text-[#1A1A1A] truncate">{number.verifiedName}</h3>
						<div className="text-[10px] font-mono text-[#888] mt-0.5">
							{number.displayPhoneNumber}
						</div>
					</div>
				</div>

				<button
					type="button"
					onClick={() => onDisconnect(number)}
					className="w-7 h-7 shrink-0 flex items-center justify-center border border-[#D1D1D1] text-[#888] hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors"
					title="Disconnect"
					aria-label={`Disconnect ${number.displayPhoneNumber}`}
				>
					<Trash2 size={12} />
				</button>
			</div>

			<div className="pl-3 pt-4 border-t border-[#F3F2EE] grid grid-cols-2 gap-4">
				<div className="min-w-0">
					<div className="text-[9px] font-mono uppercase text-[#888] mb-1">Phone number ID</div>
					<div className="text-xs font-mono font-bold text-[#1A1A1A] truncate">
						{number.phoneNumberId}
					</div>
				</div>
				<div className="min-w-0">
					<div className="text-[9px] font-mono uppercase text-[#888] mb-1">Business account ID</div>
					<div className="text-xs font-mono font-bold text-[#1A1A1A] truncate">
						{number.businessAccountId}
					</div>
				</div>
				<div className="col-span-2 text-[10px] font-mono text-[#888] flex items-center gap-1">
					<Activity size={10} /> Connected {new Date(number.createdAt).toLocaleDateString()}
				</div>
			</div>
		</div>
	);
}
