// Settings for the parish site editor, read from Netlify environment variables.
// Nothing secret is ever sent to the browser.

export const REPO = process.env.EDITOR_REPO || "seton-collaborative/our-lady-aparecida";
export const BRANCH = process.env.EDITOR_BRANCH || "main";
export const DRAFT_BRANCH_PREFIX = "cms/"; // Decap names every draft branch cms/<collection>/<slug>
export const SESSION_HOURS = 8;

const REQUIRED = {
  signIn: ["ENTRA_TENANT_ID", "ENTRA_CLIENT_ID", "ENTRA_CLIENT_SECRET", "SESSION_SECRET"],
  groups: ["SITE_EDITORS_GROUP_ID", "SITE_DESIGNERS_GROUP_ID", "SITE_ADMINS_GROUP_ID"],
};

export function missingSettings(...kinds) {
  const names = kinds.flatMap((k) => REQUIRED[k] || []);
  const missing = names.filter((n) => !process.env[n]);
  const hasGitHub =
    process.env.GITHUB_TOKEN ||
    (process.env.GITHUB_APP_ID && process.env.GITHUB_APP_PRIVATE_KEY && process.env.GITHUB_APP_INSTALLATION_ID);
  if (kinds.includes("github") && !hasGitHub) missing.push("GITHUB_TOKEN (or the three GITHUB_APP_ values)");
  return missing;
}

export const entra = () => ({
  tenant: process.env.ENTRA_TENANT_ID,
  clientId: process.env.ENTRA_CLIENT_ID,
  clientSecret: process.env.ENTRA_CLIENT_SECRET,
});

// Group object IDs from Microsoft 365, highest level first.
export const levelGroups = () => [
  { level: "admin", id: process.env.SITE_ADMINS_GROUP_ID },
  { level: "designer", id: process.env.SITE_DESIGNERS_GROUP_ID },
  { level: "editor", id: process.env.SITE_EDITORS_GROUP_ID },
];
