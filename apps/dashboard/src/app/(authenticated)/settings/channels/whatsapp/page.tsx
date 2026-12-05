"use client";

import { Activity, Lock, RotateCcw, Save, Smartphone, Sparkles, Zap } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HardwareSwitch } from "@/components/ui/hardware-switch";
import { ModeSelector } from "@/components/ui/mode-selector";
import { Slider } from "@/components/ui/slider";
import { usePlanFlag } from "@/hooks/use-plans";
import { useAgent } from "@/lib/agent-context";
import {
	getWhatsAppSettings,
	updateWhatsAppSettings,
	WHATSAPP_LOW_CONFIDENCE_ACTIONS,
	type WhatsAppLowConfidenceAction,
	type WhatsAppSettings,
} from "@/lib/whatsapp-api";

const LOW_CONFIDENCE_ACTION_COPY: Record<
	WhatsAppLowConfidenceAction,
	{ label: string; description: string }
> = {
	send: {
		label: "Reply anyway",
		description: "Send the AI reply even when its confidence is below the threshold.",
	},
	hold: {
		label: "Hold for a human",
		description:
			"Keep the AI reply as an unsent draft and mark the conversation as needing attention, so a teammate can reply from the inbox.",
	},
};

const LOW_CONFIDENCE_ACTION_OPTIONS = WHATSAPP_LOW_CONFIDENCE_ACTIONS.map((action) => ({
	value: action,
	label: LOW_CONFIDENCE_ACTION_COPY[action].label,
}));

function UpgradeOverlay() {
	return (
		<div className="absolute inset-0 z-50 flex items-center justify-center bg-[#F3F2EE]/90 backdrop-blur-[2px]">
			<div className="bg-white border border-[#D1D1D1] shadow-[8px_8px_0px_0px_rgba(26,26,26,0.08)] p-8 max-w-md text-center">
				<div className="inline-flex p-3 mb-4 border border-[#E5E5E5] bg-[#FAFAF9]">
					<Lock size={24} className="text-[#888]" />
				</div>
				<h3 className="mb-2 text-lg font-bold tracking-tight uppercase">Feature Locked</h3>
				<p className="text-xs text-[#555] mb-6 leading-relaxed">
					WhatsApp is available on the Growth plan and above. Upgrade to connect your WhatsApp
					Business numbers and let your AI agent answer them.
				</p>
				<Link
					href="/billing"
					className="inline-flex items-center gap-2 h-10 px-6 bg-[#1A1A1A] text-white text-[10px] font-bold uppercase tracking-widest hover:bg-[#333] transition-colors"
				>
					<Sparkles size={12} />
					Upgrade Plan
				</Link>
			</div>
		</div>
	);
}

export default function WhatsAppSettingsPage() {
	const { currentAgent } = useAgent();
	const planHasWhatsAppChannel = usePlanFlag("hasWhatsAppChannel");
	const [saved, setSaved] = useState<WhatsAppSettings | null>(null);
	const [draft, setDraft] = useState<WhatsAppSettings | null>(null);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);

	const loadSettings = useCallback(async () => {
		if (!currentAgent) {
			return;
		}

		setLoading(true);
		try {
			const settings = await getWhatsAppSettings(currentAgent.id);
			setSaved(settings);
			setDraft(settings);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Failed to load WhatsApp settings");
		} finally {
			setLoading(false);
		}
	}, [currentAgent]);

	useEffect(() => {
		loadSettings();
	}, [loadSettings]);

	if (!currentAgent || loading) {
		return null;
	}

	if (!saved || !draft) {
		return (
			<div className="flex flex-col items-center justify-center min-h-screen gap-4 bg-[#F3F2EE]">
				<p className="text-xs text-[#555]">WhatsApp settings could not be loaded.</p>
				<button
					type="button"
					onClick={() => loadSettings()}
					className="h-9 px-4 bg-white border border-[#D1D1D1] text-[10px] font-bold uppercase hover:bg-[#F3F2EE] text-[#555] flex items-center gap-2"
				>
					<RotateCcw size={12} /> Retry
				</button>
			</div>
		);
	}

	const isDirty =
		draft.enabled !== saved.enabled ||
		draft.confidenceThreshold !== saved.confidenceThreshold ||
		draft.lowConfidenceAction !== saved.lowConfidenceAction;

	const updateDraft = (changes: Partial<WhatsAppSettings>) => {
		setDraft((previous) => (previous ? { ...previous, ...changes } : previous));
	};

	const selectLowConfidenceAction = (value: string) => {
		const action = WHATSAPP_LOW_CONFIDENCE_ACTIONS.find((candidate) => candidate === value);
		if (!action) {
			return;
		}

		updateDraft({ lowConfidenceAction: action });
	};

	const handleSave = async () => {
		setSaving(true);
		try {
			const settings = await updateWhatsAppSettings(currentAgent.id, draft);
			setSaved(settings);
			setDraft(settings);
			toast.success("Settings saved");
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Failed to save settings");
		} finally {
			setSaving(false);
		}
	};

	return (
		<div className="relative flex flex-col min-h-screen bg-[#F3F2EE] text-[#1A1A1A] font-sans">
			{!planHasWhatsAppChannel && <UpgradeOverlay />}

			<header className="h-16 border-b border-[#D1D1D1] bg-white flex items-center justify-between px-8 sticky top-0 z-30">
				<div>
					<h1 className="text-xl font-medium tracking-tight">WhatsApp Channel</h1>
					<div className="flex items-center gap-2 text-[10px] font-mono text-[#888] uppercase mt-0.5">
						<span className="flex items-center gap-1">
							<Smartphone size={10} /> WhatsApp Cloud API
						</span>
						<span className="text-[#D1D1D1]">|</span>
						<span className={saved.enabled ? "text-green-600" : "text-red-600"}>
							{saved.enabled ? "Online" : "Offline"}
						</span>
					</div>
				</div>

				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => setDraft(saved)}
						disabled={!isDirty || saving}
						className="h-9 px-4 bg-white border border-[#D1D1D1] text-[10px] font-bold uppercase hover:bg-[#F3F2EE] text-[#555] flex items-center gap-2 disabled:opacity-50"
					>
						<RotateCcw size={12} /> Revert
					</button>
					<button
						type="button"
						onClick={handleSave}
						disabled={!isDirty || saving}
						className="h-9 px-6 bg-[#1A1A1A] text-white text-[10px] font-bold uppercase tracking-widest hover:bg-[#333] transition-colors flex items-center gap-2 shadow-sm disabled:opacity-50"
					>
						<Save size={12} /> {saving ? "Saving..." : "Save Config"}
					</button>
				</div>
			</header>

			<div className="flex-1 w-full p-8 mx-auto space-y-8 overflow-y-auto">
				<HardwareSwitch
					label="WhatsApp channel"
					description="When on, messages sent to your connected WhatsApp numbers reach your inbox and your AI agent answers them from your knowledge base. When off, incoming messages are ignored."
					checked={draft.enabled}
					onChange={(enabled) => updateDraft({ enabled })}
				/>

				<div
					className={`space-y-8 transition-opacity duration-300 ${
						draft.enabled ? "opacity-100" : "opacity-50 pointer-events-none"
					}`}
				>
					<Card variant="brutalist">
						<CardHeader variant="brutalist">
							<CardTitle icon={<Activity size={14} />}>Confidence Threshold</CardTitle>
						</CardHeader>
						<CardContent className="pt-6 space-y-3">
							<div className="flex items-end justify-between">
								<span className="text-[10px] font-mono uppercase text-[#888]">Cutoff value</span>
								<span className="text-xs font-bold font-mono border border-[#E5E5E5] px-2 py-0.5 bg-[#FAFAF9]">
									{draft.confidenceThreshold}%
								</span>
							</div>
							<Slider
								variant="brutalist"
								min={0}
								max={100}
								step={1}
								value={[draft.confidenceThreshold]}
								onValueChange={([confidenceThreshold]) => updateDraft({ confidenceThreshold })}
								aria-label="Confidence threshold"
							/>
							<p className="text-[10px] text-[#888] font-mono leading-relaxed">
								A reply scored below this value counts as low confidence. Higher values send more
								conversations to your team.
							</p>
						</CardContent>
					</Card>

					<Card variant="brutalist">
						<CardHeader variant="brutalist">
							<CardTitle icon={<Zap size={14} />}>Low Confidence Action</CardTitle>
						</CardHeader>
						<CardContent className="pt-6 space-y-3">
							<ModeSelector
								options={LOW_CONFIDENCE_ACTION_OPTIONS}
								value={draft.lowConfidenceAction}
								onChange={selectLowConfidenceAction}
							/>
							<p className="text-[10px] text-[#888] font-mono leading-relaxed">
								{LOW_CONFIDENCE_ACTION_COPY[draft.lowConfidenceAction].description}
							</p>
						</CardContent>
					</Card>
				</div>

				<Link
					href="/channels/whatsapp"
					className="flex items-center justify-between p-4 bg-white border border-[#D1D1D1] shadow-sm hover:bg-[#FAFAF9] transition-colors"
				>
					<div>
						<div className="text-xs font-bold">Connected Numbers</div>
						<p className="text-[10px] text-[#888] font-mono">
							Connect or disconnect WhatsApp Business numbers
						</p>
					</div>
					<div className="text-[#888]">→</div>
				</Link>
			</div>
		</div>
	);
}
