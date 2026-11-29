import { suomiPage } from "../lib/suomi-page.mjs";
import { handleSubmit } from "../lib/submissions.mjs";
import { handleImpression, handleStats, handleVote } from "../lib/votes.mjs";

// Ask ASSETS for the extensionless path. Fetching /credits.html gets a 307 back to /credits,
// and run_worker_first would send that redirect through this worker again.
const PAGES: Record<string, string> = {
  "/credits": "/credits",
  "/credits/": "/credits",
  "/takedown": "/takedown",
  "/takedown/": "/takedown",
};

const API_SECURITY_HEADERS: ReadonlyArray<[string, string]> = [
  ["x-content-type-options", "nosniff"],
  ["referrer-policy", "strict-origin-when-cross-origin"],
  ["permissions-policy", "camera=(), microphone=(), geolocation=(), payment=()"],
  ["content-security-policy", "default-src 'none'; frame-ancestors 'none'"],
];

function withApiSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of API_SECURITY_HEADERS) {
    if (!headers.has(name)) headers.set(name, value);
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/recommend" || url.pathname === "/api/submit") {
      return withApiSecurityHeaders(await handleSubmit(request, env));
    }
    if (url.pathname === "/api/vote") {
      return withApiSecurityHeaders(await handleVote(request, env));
    }
    if (url.pathname === "/api/impression") {
      return withApiSecurityHeaders(await handleImpression(request, env));
    }
    if (url.pathname === "/api/geo") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return withApiSecurityHeaders(
          new Response(JSON.stringify({ ok: false, error: "Method not allowed." }), {
            status: 405,
            headers: { "content-type": "application/json; charset=utf-8", allow: "GET, HEAD" },
          }),
        );
      }
      const country = String((request as any).cf?.country || "").toUpperCase();
      const body = request.method === "HEAD" ? null : JSON.stringify({ country, tv: country === "FI" ? "suomi" : "international" });
      return withApiSecurityHeaders(
        new Response(body, {
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
        }),
      );
    }
    if (url.pathname === "/api/stats") {
      const response = await handleStats(request, env);
      const headers = new Headers(response.headers);
      headers.set("access-control-allow-origin", "*");
      headers.set("access-control-expose-headers", "date");
      return withApiSecurityHeaders(new Response(response.body, { status: response.status, headers }));
    }
    if (url.pathname.startsWith("/api/")) {
      return withApiSecurityHeaders(
        new Response(JSON.stringify({ ok: false, error: "No such tape slot." }), {
          status: 404,
          headers: { "content-type": "application/json; charset=utf-8" },
        }),
      );
    }
    const page = PAGES[url.pathname];
    if (page) {
      return env.ASSETS.fetch(new Request(new URL(page, url), request));
    }
    if (url.pathname === "/suomi" || url.pathname === "/suomi/") {
      const shell = await env.ASSETS.fetch(new Request(new URL("/", url), { headers: { accept: "text/html" } }));
      if (!shell.ok) return shell;
      const html = (suomiPage as any)(await shell.text());
      const headers = new Headers(shell.headers);
      headers.delete("content-length");
      headers.delete("etag");
      headers.set("content-type", "text/html; charset=utf-8");
      headers.set("cache-control", "public, max-age=0, must-revalidate");
      return new Response(request.method === "HEAD" ? null : html, { status: 200, headers });
    }
    return env.ASSETS.fetch(request);
  },
};
