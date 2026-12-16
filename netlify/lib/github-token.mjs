// The GitHub credential the editor saves with. It never leaves the server.
//
// Two kinds are supported:
//   GITHUB_APP_ID + GITHUB_APP_PRIVATE_KEY + GITHUB_APP_INSTALLATION_ID
//       the diocesan GitHub App (the long-term setup)
//   GITHUB_TOKEN
//       a fine-grained token limited to this one repository (for the proof only)

import { createPrivateKey } from "node:crypto";
import { SignJWT } from "jose";

let cached = null; // { token, expiresAt }

export async function githubToken() {
  const { GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_APP_INSTALLATION_ID, GITHUB_TOKEN } = process.env;
  if (!(GITHUB_APP_ID && GITHUB_APP_PRIVATE_KEY && GITHUB_APP_INSTALLATION_ID)) {
    if (GITHUB_TOKEN) return GITHUB_TOKEN;
    throw new Error("No GitHub credential is set up for the editor.");
  }
  if (cached && cached.expiresAt - Date.now() > 5 * 60 * 1000) return cached.token;

  // Netlify keeps line breaks in multi-line values, but accept "\n" written out too.
  const pem = GITHUB_APP_PRIVATE_KEY.includes("\\n") ? GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, "\n") : GITHUB_APP_PRIVATE_KEY;
  const now = Math.floor(Date.now() / 1000);
  const appJwt = await new SignJWT({})
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(String(GITHUB_APP_ID))
    .setIssuedAt(now - 60)
    .setExpirationTime(now + 9 * 60)
    .sign(createPrivateKey(pem));

  const res = await fetch(`https://api.github.com/app/installations/${GITHUB_APP_INSTALLATION_ID}/access_tokens`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${appJwt}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "parish-site-editor",
    },
  });
  if (!res.ok) throw new Error(`GitHub App token request failed (${res.status})`);
  const data = await res.json();
  cached = { token: data.token, expiresAt: Date.parse(data.expires_at) };
  return cached.token;
}
