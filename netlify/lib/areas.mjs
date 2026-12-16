// Which files each level may change, from site-areas.yml on the published branch.
//
// Rules:
//   editor   may change the editor folders
//   designer may change the editor and designer folders
//   admin    may change the editor, designer and admin folders
//   locked   folders are refused for everyone using the tool (Safe Environments,
//            Financial Reports); diocesan admins change them in the repository itself
//   anything not listed (the editor's own code, admin/, netlify/, package files)
//   is refused for everyone

import yaml from "js-yaml";

const ORDER = ["editor", "designer", "admin"];

export function parseAreas(text) {
  const raw = yaml.load(text) || {};
  const list = (k) => (Array.isArray(raw[k]) ? raw[k].map(String) : []);
  return { editor: list("editor"), designer: list("designer"), admin: list("admin"), locked: list("locked") };
}

function matches(path, entry) {
  return entry.endsWith("/") ? path.startsWith(entry) : path === entry;
}

export function normalizePath(path) {
  const p = String(path || "").replace(/^\/+/, "");
  // Refuse anything that tries to climb out of the site or uses odd separators.
  if (!p || p.includes("\\") || p.split("/").some((part) => part === ".." || part === "." || part === "")) return null;
  return p;
}

export function checkPath(areas, level, rawPath) {
  const path = normalizePath(rawPath);
  if (!path) return { ok: false, reason: `"${rawPath}" is not a valid file path` };
  if (areas.locked.some((e) => matches(path, e))) {
    return { ok: false, reason: `${path} is on a locked page. Only diocesan admins change it, outside the editor.` };
  }
  const allowedLevels = ORDER.slice(0, ORDER.indexOf(level) + 1);
  if (allowedLevels.some((l) => areas[l].some((e) => matches(path, e)))) return { ok: true };
  const needed = ORDER.find((l) => areas[l].some((e) => matches(path, e)));
  if (!needed) return { ok: false, reason: `${path} can't be changed with the editor.` };
  return { ok: false, reason: `Changing ${path} needs the ${needed} level. You have the ${level} level.` };
}

export function checkPaths(areas, level, paths) {
  for (const p of paths) {
    const result = checkPath(areas, level, p);
    if (!result.ok) return result;
  }
  return { ok: true };
}
