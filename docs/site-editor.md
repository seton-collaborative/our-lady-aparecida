# Site editor (proof of the sign-in path)

Parish staff open `/admin`, sign in with their diocesan Microsoft account, and change
events and announcements in Decap CMS. Each change is a draft with a Netlify preview until
they press Publish. Nobody needs a GitHub account, and the browser never holds a GitHub key.

## How it fits together

| Piece | File | What it does |
|---|---|---|
| Editor page | `admin/index.html`, `admin/config.js` | Decap CMS 3.20.0 (pinned), set to use this site's own `/api` addresses |
| Sign-in start | `netlify/functions/auth.mjs` (`/api/auth`) | Sends the person to the diocesan Microsoft sign-in page |
| Sign-in finish | `netlify/functions/callback.mjs` (`/api/callback`) | Checks the sign-in, asks Microsoft which of the site's three groups the person is in, and gives Decap an 8-hour editor pass |
| GitHub gate | `netlify/functions/github.mjs` (`/api/github/*`), `netlify/lib/proxy.mjs` | Every Decap request to GitHub goes through here. Reads pass. Writes are limited to draft branches and checked file by file against `site-areas.yml`. Publish checks every file in the draft again. Everything else is refused. |
| Levels | `site-areas.yml` (read from `main`) | Editor, Designer and Admin folders. Locked folders are refused for everyone in the editor. |

Commits record the person as author with an `Edited-by:` line, and publishes add a
`Published-by:` line, so the GitHub history is the audit trail.

## Netlify settings

| Name | Value |
|---|---|
| `ENTRA_TENANT_ID` | Directory (tenant) ID of the diocesan Microsoft 365 tenant |
| `ENTRA_CLIENT_ID` | Application (client) ID of the "Parish Site Editor" app registration |
| `ENTRA_CLIENT_SECRET` | A client secret of that app registration |
| `SESSION_SECRET` | A long random value that signs the editor pass |
| `SITE_EDITORS_GROUP_ID` | Object ID of "Our Lady of Aparecida Website Editors" |
| `SITE_DESIGNERS_GROUP_ID` | Object ID of "Our Lady of Aparecida Website Designers" |
| `SITE_ADMINS_GROUP_ID` | Object ID of "Our Lady of Aparecida Website Admins" |
| `GITHUB_TOKEN` | For the proof: a fine-grained token for this repository only |
| `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_INSTALLATION_ID` | Later: the diocesan GitHub App, which replaces `GITHUB_TOKEN` |

The app registration needs only the `User.Read` permission that Microsoft adds by default.
Its redirect address is `https://<site address>/api/callback`, one per address the editor is
opened on.

## Checks

`npm test` runs the gate's rules against a fake GitHub (no network).

## Not in the proof yet

- Mass schedule, ministries, page text, documents and photo uploads in the forms
- A different form set for each level (today everyone sees the same two forms; the gate still enforces the level)
- The chat layer
- Moving the shared parts into the `parish-site-editor` repository for all parishes
