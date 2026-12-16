// Step 1 of sign-in. Decap opens this in a small window. It sends the person to the
// diocesan Microsoft sign-in page, with a one-time state, nonce and PKCE code.

import { createHash, randomBytes } from "node:crypto";
import { entra, missingSettings } from "../lib/settings.mjs";
import { sealCookie } from "../lib/session.mjs";
import { decapResultPage } from "../lib/popup.mjs";

const b64url = (buf) => buf.toString("base64url");

export default async (req) => {
  const origin = new URL(req.url).origin;
  const missing = missingSettings("signIn", "groups", "github");
  if (missing.length) {
    return decapResultPage(origin, {
      error: `Sign-in is not set up yet. Missing on Netlify: ${missing.join(", ")}.`,
    });
  }

  const { tenant, clientId } = entra();
  const state = b64url(randomBytes(24));
  const nonce = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash("sha256").update(verifier).digest());

  const authorize = new URL(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`);
  authorize.search = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: `${origin}/api/callback`,
    response_mode: "query",
    scope: "openid profile email User.Read",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();

  const cookie = await sealCookie({ state, nonce, verifier });
  return new Response(null, {
    status: 302,
    headers: {
      Location: authorize.toString(),
      "Set-Cookie": `__Host-editor_signin=${cookie}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
      "Cache-Control": "no-store",
    },
  });
};

export const config = { path: "/api/auth" };
