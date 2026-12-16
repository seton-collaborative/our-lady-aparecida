// /api/github/* : Decap's GitHub address. See netlify/lib/proxy.mjs for the rules.

import { githubToken } from "../lib/github-token.mjs";
import { handle, rewriteLinks } from "../lib/proxy.mjs";
import { readSession } from "../lib/session.mjs";
import { missingSettings } from "../lib/settings.mjs";

const PREFIX = "/api/github";

async function gh(method, path, { headers = {}, body } = {}) {
  const token = await githubToken();
  const h = {
    Authorization: `Bearer ${token}`,
    Accept: headers.Accept || "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "parish-site-editor",
  };
  if (headers["Content-Type"]) h["Content-Type"] = headers["Content-Type"];
  return fetch(`https://api.github.com${path}`, { method, headers: h, body });
}

export default async (req) => {
  const url = new URL(req.url);
  const cors = { "Cache-Control": "no-store" };

  const missing = missingSettings("signIn", "github");
  if (missing.length) {
    return new Response(JSON.stringify({ message: `The editor is not set up yet: ${missing.join(", ")}` }), {
      status: 503,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }

  const person = await readSession(req.headers.get("authorization"));
  if (!person) {
    return new Response(JSON.stringify({ message: "Your sign-in has ended. Please sign in again." }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }

  const path = url.pathname.slice(PREFIX.length) || "/";
  let res;
  try {
    res = await handle(
      {
        method: req.method,
        path,
        search: url.search,
        accept: req.headers.get("accept") || undefined,
        contentType: req.headers.get("content-type") || undefined,
        bodyText: ["GET", "HEAD"].includes(req.method) ? "" : await req.text(),
      },
      person,
      gh,
    );
  } catch (e) {
    console.error("proxy error", e?.message);
    return new Response(JSON.stringify({ message: "The editor could not reach GitHub. Please try again." }), {
      status: 502,
      headers: { "Content-Type": "application/json", ...cors },
    });
  }

  if (req.method !== "GET") console.log("write", JSON.stringify({ by: person.email, level: person.level, method: req.method, path, status: res.status }));

  // Pass GitHub's answer back, keeping only the headers Decap needs.
  const headers = new Headers(cors);
  for (const name of ["content-type", "etag", "last-modified", "x-ratelimit-remaining", "x-ratelimit-reset"]) {
    const v = res.headers.get(name);
    if (v) headers.set(name, v);
  }
  const link = rewriteLinks(res.headers.get("link"), `${url.origin}${PREFIX}`);
  if (link) headers.set("link", link);
  return new Response(res.status === 204 || res.status === 304 ? null : await res.arrayBuffer(), {
    status: res.status,
    headers,
  });
};

export const config = { path: "/api/github/*" };
