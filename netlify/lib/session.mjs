// The editor's own sign-in pass. After a person signs in with Microsoft, Decap holds this
// short-lived pass instead of a GitHub key. It is signed with SESSION_SECRET and says who
// the person is and what level they hold on this site.

import { SignJWT, jwtVerify } from "jose";
import { REPO, SESSION_HOURS } from "./settings.mjs";

const ISSUER = "parish-site-editor";
const key = () => new TextEncoder().encode(process.env.SESSION_SECRET || "");

export async function issueSession({ name, email, oid, level }) {
  return new SignJWT({ name, email, level })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ISSUER)
    .setAudience(REPO)
    .setSubject(oid)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_HOURS}h`)
    .sign(key());
}

export async function readSession(authorizationHeader) {
  const match = /^(?:token|bearer)\s+(.+)$/i.exec(authorizationHeader || "");
  if (!match) return null;
  try {
    const { payload } = await jwtVerify(match[1], key(), {
      issuer: ISSUER,
      audience: REPO,
      algorithms: ["HS256"],
    });
    if (!["editor", "designer", "admin"].includes(payload.level)) return null;
    return { name: payload.name, email: payload.email, oid: payload.sub, level: payload.level };
  } catch {
    return null;
  }
}

// A small signed value for the sign-in cookie (state, nonce and PKCE verifier).
export async function sealCookie(value, minutes = 10) {
  return new SignJWT(value)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(`${ISSUER}/sign-in`)
    .setExpirationTime(`${minutes}m`)
    .sign(key());
}

export async function openCookie(token) {
  try {
    const { payload } = await jwtVerify(token, key(), { issuer: `${ISSUER}/sign-in`, algorithms: ["HS256"] });
    return payload;
  } catch {
    return null;
  }
}
