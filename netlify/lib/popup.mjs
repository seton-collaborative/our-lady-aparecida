// The page shown in Decap's sign-in window at the end of sign-in. It hands Decap the
// result using Decap's own message handshake, and only to a page on this same site.

const escapeJs = (s) => JSON.stringify(s).replace(/</g, "\\u003c");

export function decapResultPage(origin, { token, error }) {
  const message = token
    ? `authorization:github:success:${JSON.stringify({ token, provider: "github" })}`
    : `authorization:github:error:${JSON.stringify({ message: error })}`;
  const visible = token
    ? "Sign-in complete. You can close this window. · Entrada concluída."
    : `Sign-in did not finish: ${error}`;

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Sign-in</title></head>
<body style="font-family: system-ui, sans-serif; padding: 2rem">
<p id="msg"></p>
<script>
(function () {
  var allowed = ${escapeJs(origin)};
  var message = ${escapeJs(message)};
  document.getElementById("msg").textContent = ${escapeJs(visible)};
  if (!window.opener) return;
  window.addEventListener("message", function (e) {
    if (e.origin !== allowed) return;
    window.opener.postMessage(message, allowed);
  }, false);
  window.opener.postMessage("authorizing:github", allowed);
})();
</script>
</body></html>`;

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Set-Cookie": "__Host-editor_signin=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
      "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'",
    },
  });
}
