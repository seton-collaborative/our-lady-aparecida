// The gate between Decap and GitHub.
//
// Decap thinks it is talking to GitHub. Every request comes here first. Reads of this one
// repository pass through. Writes are refused unless they are one of the few kinds Decap
// makes for drafts, and every file a draft touches is checked against the person's level.
// Publishing (merging a draft) checks every file in the draft again first.
// Anything not on the list is refused.

import { checkPaths, parseAreas } from "./areas.mjs";
import { BRANCH, DRAFT_BRANCH_PREFIX, REPO } from "./settings.mjs";

const json = (status, data, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders },
  });
const deny = (message, status = 403) => json(status, { message });

let areasCache = null; // { areas, at }

async function loadAreas(gh) {
  if (areasCache && Date.now() - areasCache.at < 60 * 1000) return areasCache.areas;
  const res = await gh("GET", `/repos/${REPO}/contents/site-areas.yml?ref=${encodeURIComponent(BRANCH)}`, {
    headers: { Accept: "application/vnd.github.raw+json" },
  });
  if (!res.ok) throw new Error(`could not read site-areas.yml (${res.status})`);
  const areas = parseAreas(await res.text());
  areasCache = { areas, at: Date.now() };
  return areas;
}

export function resetAreasCache() {
  areasCache = null;
}

function parseBody(text) {
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const isDraftBranch = (name) => typeof name === "string" && name.startsWith(DRAFT_BRANCH_PREFIX);

// Adds who made the change to the commit, from their Microsoft sign-in.
function stampCommit(body, person) {
  const who = { name: person.name || person.email, email: person.email };
  return {
    ...body,
    author: who,
    message: `${body.message || "Change from the site editor"}\n\nEdited-by: ${who.name} <${who.email}> (${person.level})`,
  };
}

async function checkDraftBeforePublish(gh, number, person) {
  const prRes = await gh("GET", `/repos/${REPO}/pulls/${number}`);
  if (!prRes.ok) return deny("That draft could not be found.", 404);
  const pr = await prRes.json();
  if (pr.base?.ref !== BRANCH || pr.head?.repo?.full_name !== REPO || !isDraftBranch(pr.head?.ref)) {
    return deny("Only drafts made in the editor can be published here.");
  }
  const files = [];
  for (let page = 1; page <= 30; page++) {
    const res = await gh("GET", `/repos/${REPO}/pulls/${number}/files?per_page=100&page=${page}`);
    if (!res.ok) return deny("The draft's files could not be checked.", 502);
    const batch = await res.json();
    for (const f of batch) {
      files.push(f.filename);
      if (f.previous_filename) files.push(f.previous_filename);
    }
    if (batch.length < 100) break;
  }
  const areas = await loadAreas(gh);
  const result = checkPaths(areas, person.level, files);
  return result.ok ? null : deny(result.reason);
}

/**
 * @param {object} r   { method, path, search, accept, contentType, bodyText }
 * @param {object} person  from the editor's sign-in pass
 * @param {Function} gh    (method, path, { headers, body }) => Promise<Response>, already authenticated
 */
export async function handle(r, person, gh) {
  const method = r.method.toUpperCase();
  const path = r.path;

  // Refuse paths that would change meaning once GitHub tidies them (such as %2e%2e).
  if (/%2e|%5c|\\/i.test(path) || new URL(`https://api.github.com${path}`).pathname !== path || path.includes("//")) {
    return deny("That address is not allowed.", 400);
  }

  // Decap asks who the person is. Answer from the Microsoft sign-in, not GitHub.
  if (path === "/user" && method === "GET") {
    return json(200, { login: person.email, name: person.name, email: person.email, avatar_url: null, id: person.oid });
  }

  const repoPrefix = `/repos/${REPO}`;
  if (path !== repoPrefix && !path.startsWith(`${repoPrefix}/`)) {
    return deny("The editor only works with this parish site.");
  }
  const sub = path.slice(repoPrefix.length); // "" or "/git/trees" ...

  const forward = async (body = r.bodyText) => {
    const res = await gh(method, `${path}${r.search || ""}`, {
      headers: { Accept: r.accept, "Content-Type": r.contentType },
      body: ["GET", "HEAD"].includes(method) ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    return res;
  };

  if (method === "GET" || method === "HEAD") {
    if (sub === "") {
      // Decap checks for write access. Our gate decides writes, so report push access.
      const res = await forward();
      if (!res.ok) return res;
      const repo = await res.json();
      return json(200, { ...repo, permissions: { admin: false, maintain: false, push: true, triage: false, pull: true } });
    }
    return forward();
  }

  const body = parseBody(r.bodyText);
  if (body === null) return deny("The request could not be read.", 400);
  let m;

  // File contents (no path yet; the path is checked when the file goes into a tree).
  if (method === "POST" && sub === "/git/blobs") return forward();

  // A tree lists every file a change adds, edits or deletes. Check each one.
  if (method === "POST" && sub === "/git/trees") {
    const entries = Array.isArray(body.tree) ? body.tree : [];
    if (!entries.length) return deny("Empty change.", 400);
    const result = checkPaths(await loadAreas(gh), person.level, entries.map((e) => e.path));
    return result.ok ? forward() : deny(result.reason);
  }

  if (method === "POST" && sub === "/git/commits") return forward(stampCommit(body, person));

  // New draft branch.
  if (method === "POST" && sub === "/git/refs") {
    const name = String(body.ref || "").replace(/^refs\/heads\//, "");
    if (!String(body.ref || "").startsWith("refs/heads/") || !isDraftBranch(name)) {
      return deny("The editor can only create draft branches.");
    }
    return forward();
  }

  // Move or delete a branch.
  if ((m = /^\/git\/refs\/heads\/(.+)$/.exec(sub)) && (method === "PATCH" || method === "DELETE")) {
    const name = decodeURIComponent(m[1]);
    if (isDraftBranch(name)) return forward();
    if (method === "PATCH" && name === BRANCH && person.level === "admin") return forward();
    return deny(`The editor can't change the ${name} branch directly. Publish a draft instead.`);
  }

  // Open a draft pull request.
  if (method === "POST" && sub === "/pulls") {
    if (body.base !== BRANCH || !isDraftBranch(body.head)) return deny("Drafts must come from a draft branch.");
    return forward();
  }

  // Close or retitle a draft.
  if ((m = /^\/pulls\/(\d+)$/.exec(sub)) && method === "PATCH") {
    const allowedKeys = ["state", "title", "body"];
    if (Object.keys(body).some((k) => !allowedKeys.includes(k))) return deny("That change to a draft is not allowed.");
    return forward();
  }

  // Publish: merge the draft after checking all its files again.
  if ((m = /^\/pulls\/(\d+)\/merge$/.exec(sub)) && method === "PUT") {
    const refused = await checkDraftBeforePublish(gh, m[1], person);
    if (refused) return refused;
    const stamped = {
      ...body,
      commit_message: `${body.commit_message || "Publish from the site editor"}\n\nPublished-by: ${person.name} <${person.email}> (${person.level})`,
    };
    console.log("publish", JSON.stringify({ pr: m[1], by: person.email, level: person.level }));
    return forward(stamped);
  }

  // Decap's workflow labels and notes live on issues and comments. No files change.
  if (method === "PUT" && /^\/issues\/\d+\/labels$/.test(sub)) return forward();
  if (method === "POST" && sub === "/issues") return forward();
  if (method === "PATCH" && /^\/issues\/\d+$/.test(sub)) return forward();
  if (method === "POST" && /^\/issues\/\d+\/comments$/.test(sub)) return forward();
  if ((method === "PATCH" || method === "DELETE") && /^\/issues\/comments\/\d+$/.test(sub)) return forward();

  return deny("The editor does not allow that kind of change.");
}

// GitHub's paging links point at api.github.com; point them back through the gate.
export function rewriteLinks(linkHeader, apiRoot) {
  return linkHeader ? linkHeader.replaceAll("https://api.github.com", apiRoot) : linkHeader;
}
