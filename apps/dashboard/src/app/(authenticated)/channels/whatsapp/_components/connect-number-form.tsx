"use client";

import { AlertTriangle, Link } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { WhatsAppNumberCredentials } from "@/lib/whatsapp-api";

const DIGITS_ONLY = /^\d+$/;

type CredentialField = keyof WhatsAppNumberCredentials;
type FieldErrors = Partial<Record<CredentialField, string>>;

const EMPTY_CREDENTIALS: WhatsAppNumberCredentials = {
	phoneNumberId: "",
	businessAccountId: "",
	accessToken: "",
	appSecret: "",
};

const FIELDS: ReadonlyArray<{
	name: CredentialField;
	label: string;
	hint: string;
	digitsOnly: boolean;
}> = [
	{
		name: "phoneNumberId",
		label: "Phone number ID",
		hint: "WhatsApp > API Setup in your Meta app. Not the phone number itself.",
		digitsOnly: true,
	},
	{
		name: "businessAccountId",
		label: "WhatsApp Business Account ID",
		hint: "Shown next to the phone number ID on the same page.",
		digitsOnly: true,
	},
	{
		name: "accessToken",
		label: "Access token",
		hint: "A system user token with whatsapp_business_messaging and whatsapp_business_management.",
		digitsOnly: false,
	},
	{
		name: "appSecret",
		label: "App secret",
		hint: "App settings > Basic in your Meta app. Verifies that webhooks come from Meta.",
		digitsOnly: false,
	},
];

function validate(credentials: WhatsAppNumberCredentials): FieldErrors {
	const errors: FieldErrors = {};
	for (const field of FIELDS) {
		const value = credentials[field.name];
		if (!value) {
			errors[field.name] = `${field.label} is required`;
			continue;
		}
		if (field.digitsOnly && !DIGITS_ONLY.test(value)) {
			errors[field.name] = `${field.label} must contain digits only`;
		}
	}
	return errors;
}

interface ConnectNumberFormProps {
	onConnect: (credentials: WhatsAppNumberCredentials) => Promise<void>;
}

export function ConnectNumberForm({ onConnect }: ConnectNumberFormProps) {
	const [credentials, setCredentials] = useState(EMPTY_CREDENTIALS);
	const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
	const [serverError, setServerError] = useState<string | null>(null);
	const [submitting, setSubmitting] = useState(false);

	const updateField = (name: CredentialField, value: string) => {
		setCredentials((previous) => ({ ...previous, [name]: value }));
		setFieldErrors((previous) => ({ ...previous, [name]: undefined }));
	};

	const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const trimmed: WhatsAppNumberCredentials = {
			phoneNumberId: credentials.phoneNumberId.trim(),
			businessAccountId: credentials.businessAccountId.trim(),
			accessToken: credentials.accessToken.trim(),
			appSecret: credentials.appSecret.trim(),
		};
		const errors = validate(trimmed);
		setFieldErrors(errors);
		setServerError(null);
		if (Object.keys(errors).length > 0) {
			return;
		}

		setSubmitting(true);
		try {
			await onConnect(trimmed);
			setCredentials(EMPTY_CREDENTIALS);
		} catch (error) {
			setServerError(error instanceof Error ? error.message : "Failed to connect number");
		} finally {
			setSubmitting(false);
		}
	};

	return (
		<form onSubmit={handleSubmit} noValidate className="bg-white border border-[#D1D1D1] p-6">
			<div className="space-y-5">
				{FIELDS.map((field) => {
					const inputId = `whatsapp-${field.name}`;
					const error = fieldErrors[field.name];
					return (
						<div key={field.name}>
							<Label
								htmlFor={inputId}
								className="mb-1.5 text-[9px] font-mono uppercase text-[#888]"
							>
								{field.label}
							</Label>
							<Input
								id={inputId}
								type={field.digitsOnly ? "text" : "password"}
								inputMode={field.digitsOnly ? "numeric" : undefined}
								autoComplete="off"
								spellCheck={false}
								value={credentials[field.name]}
								onChange={(event) => updateField(field.name, event.target.value)}
								aria-invalid={Boolean(error)}
								aria-describedby={`${inputId}-hint`}
								disabled={submitting}
								className="h-10 p-3 font-mono text-xs"
							/>
							<p
								id={`${inputId}-hint`}
								className={`mt-1 text-[10px] font-mono ${error ? "text-red-600" : "text-[#888]"}`}
							>
								{error ?? field.hint}
							</p>
						</div>
					);
				})}
			</div>

			{serverError && (
				<div
					role="alert"
					className="flex items-start gap-3 p-3 mt-5 text-[11px] text-red-800 border border-red-200 bg-red-50"
				>
					<AlertTriangle size={14} className="mt-0.5 shrink-0" />
					<span className="break-words">{serverError}</span>
				</div>
			)}

			<button
				type="submit"
				disabled={submitting}
				className="mt-6 h-9 px-6 bg-[#1A1A1A] text-white text-[10px] font-bold uppercase tracking-widest hover:bg-[#333] transition-colors flex items-center gap-2 disabled:opacity-50"
			>
				<Link size={12} /> {submitting ? "Connecting..." : "Connect Number"}
			</button>
		</form>
	);
}
