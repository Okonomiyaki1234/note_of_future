const allowListEntries = (process.env.NEXT_PUBLIC_ALLOWED_EMAILS ?? "")
  .split(",")
  .map((entry) => entry.trim().toLowerCase())
  .filter((entry) => entry.length > 0);

const allowedExactEmails = new Set(
  allowListEntries.filter((entry) => !entry.startsWith("@"))
);

const allowedDomains = allowListEntries
  .filter((entry) => entry.startsWith("@"))
  .map((entry) => entry.slice(1))
  .filter((domain) => domain.length > 0);

export function hasAllowedEmailConfig() {
  return allowedExactEmails.size > 0 || allowedDomains.length > 0;
}

export function isAllowedEmail(email: string | null | undefined) {
  if (!email) {
    return false;
  }

  const normalizedEmail = email.trim().toLowerCase();

  if (allowedExactEmails.has(normalizedEmail)) {
    return true;
  }

  const atIndex = normalizedEmail.lastIndexOf("@");
  if (atIndex < 0) {
    return false;
  }

  const emailDomain = normalizedEmail.slice(atIndex + 1);
  return allowedDomains.includes(emailDomain);
}