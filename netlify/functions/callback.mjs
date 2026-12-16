// Step 2 of sign-in. Microsoft sends the person back here. We check the sign-in,
// look up which of the site's three Microsoft 365 groups they are in, and give Decap
// our own short-lived pass. No GitHub key goes to the browser.

import { createRemoteJWKSet, jwtVerify } from "jose";
import { entra, levelGroups, missingSettings } from "../lib/settings.mjs";
import { issueSession, openCookie } from "../lib/session.mjs";
import { decapResultPage } from "../lib/popup.mjs";

let jwks = null;

function readCookie(req, name) {
  const header = req.headers.get("cookie") || "";
  for (const part of header.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return null;
}

export default async (req) => {
  const url = new URL(req.url);
  const origin = url.origin;
  const fail = (error) => decapResultPage(origin, { error });

  const missing = missingSettings("signIn", "groups", "github");
  if (missing.length) return fail(`Sign-in is not set up yet. Missing on Netlify: ${missing.join(", ")}.`);

  if (url.searchParams.get("error")) {
    return fail(url.searchParams.get("error_description") || url.searchParams.get("error"));
  }

  const saved = await openCookie(readCookie(req, "__Host-editor_signin"));
  if (!saved || !url.searchParams.get("state") || saved.state !== url.searchParams.get("state")) {
    return fail("The sign-in took too long or was started in another window. Please try again.");
  }

  const { tenant, clientId, clientSecret } = entra();

  // Trade the one-time code for tokens.
  const tokenRes = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "authorization_code",
      code: url.searchParams.get("code") || "",
      redirect_uri: `${origin}/api/callback`,
      code_verifier: saved.verifier,
      scope: "openid profile email User.Read",
    }),
  });
  const tokens = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokens.id_token || !tokens.access_token) {
    console.error("token exchange failed", tokenRes.status, tokens.error, tokens.error_codes);
    return fail("Microsoft did not accept the sign-in. Please try again.");
  }

  // Check the ID token really came from the diocesan tenant for this app.
  let claims;
  try {
    jwks ||= createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenant}/discovery/v2.0/keys`));
    ({ payload: claims } = await jwtVerify(tokens.id_token, jwks, {
      issuer: `https://login.microsoftonline.com/${tenant}/v2.0`,
      audience: clientId,
    }));
  } catch (e) {
    console.error("id token check failed", e?.code);
    return fail("The sign-in could not be verified.");
  }
  if (claims.nonce !== saved.nonce || claims.tid !== tenant) return fail("The sign-in could not be verified.");

  // Which of the site's groups is the person in? Asks Microsoft Graph about the
  // signed-in person only, which needs no more than the basic User.Read permission.
  const groups = levelGroups();
  const graphRes = await fetch("https://graph.microsoft.com/v1.0/me/checkMemberGroups", {
    method: "POST",
    headers: { Authorization: `Bearer ${tokens.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ groupIds: groups.map((g) => g.id) }),
  });
  const membership = await graphRes.json().catch(() => ({}));
  if (!graphRes.ok || !Array.isArray(membership.value)) {
    console.error("group check failed", graphRes.status);
    return fail("Your site access could not be checked. Please try again.");
  }
  const level = groups.find((g) => membership.value.includes(g.id))?.level;
  if (!level) {
    return fail("Your account is not in this site's editor groups. Ask the site admin to add you.");
  }

  const person = {
    name: claims.name || claims.preferred_username,
    email: claims.email || claims.preferred_username,
    oid: claims.oid,
    level,
  };
  console.log("signed in", JSON.stringify({ email: person.email, level }));
  return decapResultPage(origin, { token: await issueSession(person) });
};

export const config = { path: "/api/callback" };
