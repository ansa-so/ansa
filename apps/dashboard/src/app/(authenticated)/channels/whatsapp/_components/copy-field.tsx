"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const COPIED_FEEDBACK_MS = 2000;

export function CopyField({ label, value }: { label: string; value: string }) {
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		if (!copied) {
			return;
		}

		const timer = setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
		return () => clearTimeout(timer);
	}, [copied]);

	const handleCopy = async () => {
		try {
			await navigator.clipboard.writeText(value);
			setCopied(true);
			toast.success(`${label} copied to clipboard`);
		} catch {
			toast.error(`Could not copy ${label.toLowerCase()}`);
		}
	};

	return (
		<div>
			<div className="mb-1.5 text-[9px] font-mono uppercase text-[#888]">{label}</div>
			<div className="flex items-center gap-2">
				<div className="flex-1 min-w-0 h-9 bg-[#FAFAF9] border border-[#D1D1D1] px-3 flex items-center text-xs font-mono text-[#555] select-all">
					<span className="truncate">{value}</span>
				</div>
				<button
					type="button"
					onClick={handleCopy}
					aria-label={`Copy ${label}`}
					className="h-9 px-3 bg-white border border-[#D1D1D1] hover:border-[#1A1A1A] hover:bg-[#1A1A1A] hover:text-white transition-colors"
				>
					{copied ? <Check size={12} /> : <Copy size={12} />}
				</button>
			</div>
		</div>
	);
}
