// Checks the editor's GitHub gate without touching GitHub: a fake GitHub records what
// would have been sent. Run with: npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { handle, resetAreasCache, rewriteLinks } from "../netlify/lib/proxy.mjs";
import { checkPath, parseAreas } from "../netlify/lib/areas.mjs";

process.env.SESSION_SECRET = "test-secret-for-unit-tests-only-0123456789";
const { issueSession, readSession } = await import("../netlify/lib/session.mjs");

const REPO = "/repos/seton-collaborative/our-lady-aparecida";
const areasText = fs.readFileSync(new URL("../site-areas.yml", import.meta.url), "utf8");
const editor = { name: "Gabriela Test", email: "gabriela@example.org", oid: "1", level: "editor" };
const designer = { ...editor, level: "designer" };
const admin = { ...editor, level: "admin" };

function fakeGitHub({ prFiles = [], pr = null } = {}) {
  const calls = [];
  const gh = async (method, path, opts = {}) => {
    calls.push({ method, path, body: opts.body });
    if (path.includes("/contents/site-areas.yml")) return new Response(areasText, { status: 200 });
    if (method === "GET" && /\/pulls\/\d+\/files/.test(path)) return Response.json(prFiles);
    if (method === "GET" && /\/pulls\/\d+$/.test(path)) return Response.json(pr);
    if (method === "GET" && path === REPO) return Response.json({ full_name: "seton-collaborative/our-lady-aparecida", permissions: { push: false } });
    return Response.json({ ok: true }, { status: 201 });
  };
  return { gh, calls, writes: () => calls.filter((c) => c.method !== "GET") };
}

const req = (method, path, body) => ({ method, path, search: "", bodyText: body ? JSON.stringify(body) : "" });

test("areas: editor may change content, not design, site or locked pages", () => {
  const a = parseAreas(areasText);
  assert.equal(checkPath(a, "editor", "content/events/x.yml").ok, true);
  assert.equal(checkPath(a, "editor", "documents/bulletins/x.pdf").ok, true);
  assert.equal(checkPath(a, "editor", "design/theme.yml").ok, false);
  assert.equal(checkPath(a, "editor", "site/pages/index.njk").ok, false);
  assert.equal(checkPath(a, "editor", "documents/financials/x.pdf").ok, false);
  assert.equal(checkPath(a, "designer", "images/uploads/a.jpg").ok, true);
  assert.equal(checkPath(a, "designer", "site/_data/menu.yml").ok, false);
  assert.equal(checkPath(a, "admin", "site/_data/menu.yml").ok, true);
  assert.equal(checkPath(a, "admin", "site/locked/safe-environments.njk").ok, false, "locked for everyone in the tool");
  assert.equal(checkPath(a, "admin", "netlify/functions/github.mjs").ok, false, "the editor's own code is never editable");
  assert.equal(checkPath(a, "admin", "admin/config.js").ok, false);
  assert.equal(checkPath(a, "editor", "content/../site/pages/index.njk").ok, false);
});

test("session pass round trip, and a forged pass is refused", async () => {
  const token = await issueSession(editor);
  const back = await readSession(`token ${token}`);
  assert.equal(back.email, editor.email);
  assert.equal(back.level, "editor");
  assert.equal(await readSession(`token ${token}x`), null);
  assert.equal(await readSession(""), null);
});

test("who am I comes from the Microsoft sign-in", async () => {
  const f = fakeGitHub();
  const res = await handle(req("GET", "/user"), editor, f.gh);
  assert.equal((await res.json()).login, editor.email);
  assert.equal(f.calls.length, 0);
});

test("repo check reports push access so Decap opens", async () => {
  const f = fakeGitHub();
  const res = await handle(req("GET", REPO), editor, f.gh);
  assert.equal((await res.json()).permissions.push, true);
});

test("other repositories and odd paths are refused", async () => {
  const f = fakeGitHub();
  assert.equal((await handle(req("GET", "/repos/someone/else"), editor, f.gh)).status, 403);
  assert.equal((await handle(req("GET", `${REPO}/%2e%2e/%2e%2e/user/repos`), editor, f.gh)).status, 400);
  assert.equal((await handle(req("DELETE", REPO), admin, f.gh)).status, 403);
  assert.equal((await handle(req("PUT", `${REPO}/contents/site/pages/index.njk`, {}), admin, f.gh)).status, 403);
  assert.equal(f.writes().length, 0);
});

test("editor can save an event to a draft tree, but not the theme", async () => {
  const f = fakeGitHub();
  const ok = await handle(req("POST", `${REPO}/git/trees`, { base_tree: "a", tree: [{ path: "content/events/2027-01-01-x.yml", mode: "100644", type: "blob", sha: "b" }] }), editor, f.gh);
  assert.equal(ok.status, 201);
  const no = await handle(req("POST", `${REPO}/git/trees`, { base_tree: "a", tree: [{ path: "content/events/ok.yml" }, { path: "design/theme.yml" }] }), editor, f.gh);
  assert.equal(no.status, 403);
  assert.match((await no.json()).message, /designer/);
  const yes = await handle(req("POST", `${REPO}/git/trees`, { tree: [{ path: "design/theme.yml" }] }), designer, f.gh);
  assert.equal(yes.status, 201);
});

test("commits carry the person's name", async () => {
  const f = fakeGitHub();
  await handle(req("POST", `${REPO}/git/commits`, { message: "Create Events “x”", tree: "t", parents: ["p"] }), editor, f.gh);
  const sent = JSON.parse(f.writes()[0].body);
  assert.deepEqual(sent.author, { name: editor.name, email: editor.email });
  assert.match(sent.message, /Edited-by: Gabriela Test <gabriela@example.org> \(editor\)/);
});

test("branches: drafts only, main never by an editor", async () => {
  const f = fakeGitHub();
  assert.equal((await handle(req("POST", `${REPO}/git/refs`, { ref: "refs/heads/cms/events/x", sha: "s" }), editor, f.gh)).status, 201);
  assert.equal((await handle(req("POST", `${REPO}/git/refs`, { ref: "refs/heads/sneaky", sha: "s" }), editor, f.gh)).status, 403);
  assert.equal((await handle(req("PATCH", `${REPO}/git/refs/heads/cms%2Fevents%2Fx`, { sha: "s", force: true }), editor, f.gh)).status, 201);
  assert.equal((await handle(req("PATCH", `${REPO}/git/refs/heads/main`, { sha: "s" }), editor, f.gh)).status, 403);
  assert.equal((await handle(req("DELETE", `${REPO}/git/refs/heads/main`), admin, f.gh)).status, 403);
  assert.equal((await handle(req("DELETE", `${REPO}/git/refs/heads/cms%2Fevents%2Fx`), editor, f.gh)).status, 201);
});

test("draft pull requests must come from a draft branch into main", async () => {
  const f = fakeGitHub();
  assert.equal((await handle(req("POST", `${REPO}/pulls`, { title: "x", head: "cms/events/x", base: "main" }), editor, f.gh)).status, 201);
  assert.equal((await handle(req("POST", `${REPO}/pulls`, { title: "x", head: "other", base: "main" }), editor, f.gh)).status, 403);
  assert.equal((await handle(req("PATCH", `${REPO}/pulls/5`, { state: "closed" }), editor, f.gh)).status, 201);
  assert.equal((await handle(req("PATCH", `${REPO}/pulls/5`, { base: "other" }), editor, f.gh)).status, 403);
});

test("publish checks every file in the draft again", async () => {
  resetAreasCache();
  const pr = { base: { ref: "main" }, head: { ref: "cms/events/x", repo: { full_name: "seton-collaborative/our-lady-aparecida" } } };
  const good = fakeGitHub({ pr, prFiles: [{ filename: "content/events/x.yml" }] });
  const okRes = await handle(req("PUT", `${REPO}/pulls/7/merge`, { merge_method: "merge", commit_message: "Automatically generated." }), editor, good.gh);
  assert.equal(okRes.status, 201);
  assert.match(JSON.parse(good.writes()[0].body).commit_message, /Published-by: Gabriela Test/);

  const bad = fakeGitHub({ pr, prFiles: [{ filename: "content/events/x.yml" }, { filename: "site/locked/safe-environments.njk" }] });
  assert.equal((await handle(req("PUT", `${REPO}/pulls/7/merge`, {}), admin, bad.gh)).status, 403);
  assert.equal(bad.writes().length, 0);

  const notDraft = fakeGitHub({ pr: { ...pr, head: { ref: "feature", repo: pr.head.repo } }, prFiles: [] });
  assert.equal((await handle(req("PUT", `${REPO}/pulls/7/merge`, {}), admin, notDraft.gh)).status, 403);
});

test("paging links are pointed back through the gate", () => {
  assert.equal(
    rewriteLinks('<https://api.github.com/repos/a/b/pulls?page=2>; rel="next"', "https://site.example/api/github"),
    '<https://site.example/api/github/repos/a/b/pulls?page=2>; rel="next"',
  );
});
