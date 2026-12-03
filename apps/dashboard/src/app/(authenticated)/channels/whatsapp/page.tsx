"use client";

import {
	Crown,
	Link as LinkIcon,
	Lock,
	Radio,
	RefreshCw,
	RotateCcw,
	Smartphone,
	Sparkles,
	Zap,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { usePlanFlag } from "@/hooks/use-plans";
import { useAgent } from "@/lib/agent-context";
import {
	connectWhatsAppNumber,
	disconnectWhatsAppNumber,
	getWhatsAppNumbers,
	getWhatsAppSettings,
	type WhatsAppNumber,
	type WhatsAppNumberCredentials,
} from "@/lib/whatsapp-api";
import { ConnectNumberForm } from "./_components/connect-number-form";
import { NumberCard } from "./_components/number-card";
import { WebhookSetupCard } from "./_components/webhook-setup-card";

const LOCKED_SECTION_CLASS = "opacity-60 pointer-events-none select-none grayscale-[50%]";

function UpgradeNotice() {
	return (
		<div className="relative flex items-start gap-4 p-4 overflow-hidden border border-yellow-200 bg-yellow-50">
			<div className="absolute top-0 right-0 p-4 pointer-events-none opacity-10">
				<Crown size={120} />
			</div>
			<div className="z-10 p-2 text-yellow-700 bg-yellow-100 border border-yellow-200 rounded-sm">
				<Lock size={16} />
			</div>
			<div className="z-10">
				<h3 className="mb-1 text-xs font-bold text-yellow-900 uppercase">Growth plan and above</h3>
				<p className="text-[11px] text-yellow-800/80 max-w-xl leading-relaxed mb-3">
					<strong>WhatsApp</strong> lets your AI agent answer messages sent to your WhatsApp
					Business numbers from your knowledge base. It is available on the Growth plan and above.
				</p>
				<Link
					href="/billing"
					className="inline-flex items-center gap-2 bg-[#1A1A1A] text-white px-4 py-2 text-[9px] font-bold uppercase tracking-widest hover:bg-[#333]"
				>
					<Sparkles size={10} />
					Upgrade Plan
				</Link>
			</div>
		</div>
	);
}

function LoadingSkeleton() {
	return (
		<div className="flex min-h-screen bg-[#F3F2EE]">
			<main className="flex flex-col flex-1 min-w-0">
				<header className="h-16 border-b border-[#D1D1D1] bg-white flex items-center px-8">
					<div className="animate-pulse">
						<div className="h-5 w-48 bg-[#E5E5E5] rounded mb-2" />
						<div className="h-3 w-32 bg-[#E5E5E5] rounded" />
					</div>
				</header>
				<div className="flex-1 w-full max-w-5xl p-8 mx-auto">
					<div className="space-y-8 animate-pulse">
						<div className="h-40 bg-[#E5E5E5] rounded" />
						<div className="h-64 bg-[#E5E5E5] rounded" />
					</div>
				</div>
			</main>
		</div>
	);
}

export default function WhatsAppChannelPage() {
	const { currentAgent } = useAgent();
	const planHasWhatsAppChannel = usePlanFlag("hasWhatsAppChannel");
	const [loading, setLoading] = useState(true);
	const [numbers, setNumbers] = useState<WhatsAppNumber[]>([]);
	const [callbackUrl, setCallbackUrl] = useState("");
	const [channelEnabled, setChannelEnabled] = useState(false);
	const [numberToDisconnect, setNumberToDisconnect] = useState<WhatsAppNumber | null>(null);

	const loadData = useCallback(async () => {
		if (!currentAgent) {
			return;
		}

		setLoading(true);
		try {
			const [numberList, settings] = await Promise.all([
				getWhatsAppNumbers(currentAgent.id),
				getWhatsAppSettings(currentAgent.id),
			]);
			setNumbers(numberList.numbers);
			setCallbackUrl(numberList.webhookCallbackUrl);
			setChannelEnabled(settings.enabled);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Failed to load WhatsApp numbers");
		} finally {
			setLoading(false);
		}
	}, [currentAgent]);

	useEffect(() => {
		loadData();
	}, [loadData]);

	const handleConnect = async (credentials: WhatsAppNumberCredentials) => {
		if (!currentAgent) {
			return;
		}

		const number = await connectWhatsAppNumber(currentAgent.id, credentials);
		toast.success(`Connected ${number.displayPhoneNumber}`);
		await loadData();
	};

	const handleDisconnect = async () => {
		if (!numberToDisconnect) {
			return;
		}

		try {
			await disconnectWhatsAppNumber(numberToDisconnect.id);
			toast.success(`Disconnected ${numberToDisconnect.displayPhoneNumber}`);
			await loadData();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Failed to disconnect number");
		} finally {
			setNumberToDisconnect(null);
		}
	};

	if (!currentAgent || loading) {
		return <LoadingSkeleton />;
	}

	const isLive = channelEnabled && numbers.length > 0;
	const lockedClass = planHasWhatsAppChannel ? "" : LOCKED_SECTION_CLASS;

	return (
		<div className="flex min-h-screen bg-[#F3F2EE] text-[#1A1A1A] font-sans selection:bg-[#1A1A1A] selection:text-[#F3F2EE]">
			<main className="flex flex-col flex-1 min-w-0">
				<header className="h-16 border-b border-[#D1D1D1] bg-white flex items-center justify-between px-8 sticky top-0 z-30">
					<div>
						<h1 className="text-xl font-medium tracking-tight">WhatsApp Gateway</h1>
						<div className="flex items-center gap-2 text-[10px] font-mono text-[#888] uppercase mt-0.5">
							<span className="flex items-center gap-1">
								<Smartphone size={10} /> WhatsApp Cloud API
							</span>
							<span className="text-[#D1D1D1]">|</span>
							<span
								className={`flex items-center gap-1 ${isLive ? "text-green-600" : "text-[#888]"}`}
							>
								<Radio size={10} /> {isLive ? "Online" : "Offline"}
							</span>
						</div>
					</div>

					<button
						type="button"
						onClick={() => loadData()}
						className="h-9 px-4 bg-white border border-[#D1D1D1] text-[10px] font-bold uppercase hover:bg-[#F3F2EE] text-[#555] flex items-center gap-2"
					>
						<RotateCcw size={12} /> Reload
					</button>
				</header>

				<div className="flex-1 w-full p-8 mx-auto space-y-8 overflow-y-auto">
					{!planHasWhatsAppChannel && <UpgradeNotice />}

					<section className={lockedClass}>
						<div className="flex items-center justify-between mb-4">
							<div className="flex items-center gap-2">
								<Zap size={14} />
								<h3 className="text-xs font-bold tracking-widest uppercase">Connected Numbers</h3>
							</div>
							<span className="text-[9px] font-mono uppercase bg-[#F3F2EE] px-2 py-1 border border-[#E5E5E5] text-[#555]">
								{numbers.length} {numbers.length === 1 ? "Number" : "Numbers"}
							</span>
						</div>

						{numbers.length === 0 ? (
							<div className="border border-dashed border-[#D1D1D1] bg-white p-8 text-center">
								<div className="w-12 h-12 bg-[#F3F2EE] rounded-full flex items-center justify-center mx-auto mb-4">
									<Smartphone size={24} className="text-[#888]" />
								</div>
								<h4 className="mb-2 text-sm font-bold">No numbers connected</h4>
								<p className="text-[11px] text-[#888] max-w-sm mx-auto">
									Connect a WhatsApp Business number below so your AI agent can answer the messages
									it receives.
								</p>
							</div>
						) : (
							<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
								{numbers.map((number) => (
									<NumberCard
										key={number.id}
										number={number}
										onDisconnect={setNumberToDisconnect}
									/>
								))}
							</div>
						)}
					</section>

					<section
						className={`grid grid-cols-1 lg:grid-cols-2 gap-8 pt-8 border-t border-[#D1D1D1] ${lockedClass}`}
					>
						<div>
							<div className="flex items-center gap-2 mb-6">
								<LinkIcon size={14} />
								<h3 className="text-xs font-bold tracking-widest uppercase">Connect a Number</h3>
							</div>
							<ConnectNumberForm onConnect={handleConnect} />
						</div>

						<WebhookSetupCard callbackUrl={callbackUrl} numbers={numbers} />
					</section>

					{planHasWhatsAppChannel && numbers.length > 0 && (
						<section className="pt-8 border-t border-[#D1D1D1]">
							<Link
								href="/settings/channels/whatsapp"
								className="inline-flex items-center gap-2 text-[10px] font-bold uppercase text-[#555] hover:text-[#1A1A1A] underline-offset-2 hover:underline"
							>
								<RefreshCw size={12} /> Configure AI Response Settings
							</Link>
						</section>
					)}
				</div>
			</main>

			<AlertDialog
				open={numberToDisconnect !== null}
				onOpenChange={(open) => {
					if (!open) {
						setNumberToDisconnect(null);
					}
				}}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							Disconnect {numberToDisconnect?.displayPhoneNumber}?
						</AlertDialogTitle>
						<AlertDialogDescription>
							Your agent stops answering messages sent to this number, and you can no longer reply
							to its conversations from the inbox. Past conversations stay in the inbox.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction onClick={handleDisconnect} className="bg-red-600 hover:bg-red-700">
							Disconnect
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
