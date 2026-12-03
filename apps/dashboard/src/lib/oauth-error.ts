const OAUTH_ERROR_MESSAGES: Record<string, string> = {
	email_not_found:
		"We couldn't read an email address from your account. Add a verified email to it, or sign up with email instead.",
};

const DEFAULT_OAUTH_ERROR_MESSAGE = "Social sign-in failed. Please try again.";

export function getOAuthErrorMessage(errorCode: string | null): string {
	if (!errorCode) {
		return "";
	}

	return OAUTH_ERROR_MESSAGES[errorCode] ?? DEFAULT_OAUTH_ERROR_MESSAGE;
}
