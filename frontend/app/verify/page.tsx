"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { AuthProvider, useAuth } from "@/hooks/useAuth";

type VerifyState =
  | { status: "idle" }
  | { status: "verifying" }
  | { status: "success"; redirectInMs: number }
  | { status: "error"; kind: "expired" | "invalid" | "missing" | "unknown"; message: string };

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

function classifyErrorMessage(msg: string): "expired" | "invalid" | "unknown" {
  const s = msg.toLowerCase();
  if (s.includes("expired") || s.includes("expiry")) return "expired";
  if (s.includes("invalid") || s.includes("not valid") || s.includes("malformed")) return "invalid";
  return "unknown";
}

function clearQueryParams() {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    url.search = "";
    url.hash = "";
    window.history.replaceState({}, document.title, url.toString());
  } catch {
    // ignore
  }
}

function formatExpiry(expiresAt: string | null | undefined) {
  if (!expiresAt) return "Not available";
  const ts = Date.parse(expiresAt);
  if (Number.isNaN(ts)) return "Not available";
  return new Date(ts).toLocaleString();
}

function VerifyInner() {
  const auth = useAuth();
  const router = useRouter();
  const params = useSearchParams();

  const [state, setState] = React.useState<VerifyState>({ status: "idle" });
  const capturedTokenRef = React.useRef<string | null>(null);

  const token = React.useMemo(() => {
    const t = params.get("token") ?? params.get("t");
    return (t ?? "").trim();
  }, [params]);

  const goDashboard = React.useCallback(() => {
    router.push("/dashboard");
  }, [router]);

  const verifyToken = auth.verifyToken;

  React.useEffect(() => {
    let timer: number | null = null;
    let cancelled = false;

    async function run() {
      // Capture token once so URL cleanup or rerenders don't lose it mid-flow.
      if (!capturedTokenRef.current) {
        const fromParams = token;
        let fromLocation = "";
        if (typeof window !== "undefined") {
          const qs = new URLSearchParams(window.location.search);
          fromLocation = (qs.get("token") ?? qs.get("t") ?? "").trim();
        }
        capturedTokenRef.current = fromParams || fromLocation || "";
      }
      const stableToken = capturedTokenRef.current;

      // Security: clear URL parameters only after token is captured.
      clearQueryParams();

      if (!stableToken) {
        setState({
          status: "error",
          kind: "missing",
          message: "Missing token in the URL. Please request a new token.",
        });
        return;
      }

      setState({ status: "verifying" });

      const ok = await verifyToken(stableToken);
      if (cancelled) return;

      if (!ok) {
        const msg = "Token verification failed.";
        const kind = classifyErrorMessage(msg);
        setState({
          status: "error",
          kind,
          message: msg,
        });
        return;
      }

      // At this point, the useAuth hook has persisted the session details it knows about
      // (session id / expiry). Refresh/access token storage is handled by the auth flow
      // that issued them (requestToken / refresh).
      const redirectInMs = 3000;
      setState({ status: "success", redirectInMs });

      const started = Date.now();
      timer = window.setInterval(() => {
        const remaining = Math.max(0, redirectInMs - (Date.now() - started));
        if (remaining <= 0) {
          if (timer) window.clearInterval(timer);
          timer = null;
          goDashboard();
          return;
        }
        setState({ status: "success", redirectInMs: remaining });
      }, 250);
    }

    void run();

    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
    };
    // Intentionally exclude auth.error from deps so we don't re-run verification.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goDashboard, verifyToken]);

  const title =
    state.status === "verifying"
      ? "Verifying token…"
      : state.status === "success"
        ? "Verified"
        : state.status === "error"
          ? "Verification failed"
          : "Verify";

  return (
    <main className="min-h-screen" id="main">
      <div className="mx-auto w-full max-w-2xl px-4 py-10">
        <div className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-8">
          <div className="text-xs font-semibold tracking-wide text-gray-500">ARSO Standards</div>
          <h1 className="mt-2 text-2xl font-semibold text-gray-900">{title}</h1>
          <p className="mt-2 text-sm text-gray-600">
            {state.status === "verifying"
              ? "Please wait while we verify your token."
              : state.status === "success"
                ? "Your token is valid. Redirecting you to the dashboard."
                : state.status === "error"
                  ? "We couldn’t verify your token."
                  : "Preparing verification…"}
          </p>

          {state.status === "verifying" ? (
            <div className="mt-5 flex items-center gap-3 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-3 text-sm text-gray-700">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-gray-200 border-t-slate-600" aria-hidden />
              Verifying…
            </div>
          ) : null}

          {state.status === "success" ? (
            <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-800 text-emerald-800" role="status" aria-live="polite">
              <div className="text-xs font-semibold uppercase tracking-wide text-emerald-800/80">Success</div>
              <div className="mt-1">
                Redirecting in{" "}
                <span className="font-semibold">{Math.ceil(state.redirectInMs / 1000)}s</span>.
              </div>
              <div className="mt-2 text-xs text-emerald-900/90">
                Requester: <span className="font-semibold">{auth.session.requestName ?? "Authenticated user"}</span>
                {auth.session.country ? (
                  <>
                    {" "}
                    · Country: <span className="font-semibold">{auth.session.country}</span>
                  </>
                ) : null}
              </div>
              <div className="mt-1 text-xs text-emerald-900/90">
                Token expiry: <span className="font-semibold">{formatExpiry(auth.session.expiresAt)}</span>
              </div>
            </div>
          ) : null}

          {state.status === "error" ? (
            <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-800 text-emerald-800" role="alert">
              <div className="text-xs font-semibold uppercase tracking-wide text-emerald-800/80">
                {state.kind === "expired"
                  ? "Expired token"
                  : state.kind === "invalid"
                    ? "Invalid token"
                    : state.kind === "missing"
                      ? "Missing token"
                      : "Error"}
              </div>
              <div className="mt-1">{state.message}</div>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <a
                  href="/#request"
                  className={cn(
                    "inline-flex items-center justify-center rounded-2xl px-4 py-3 text-sm font-semibold",
                    "bg-rose-500/15 border border-rose-400/25 text-emerald-800",
                    "hover:bg-slate-600 hover:border-slate-500",
                    "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  )}
                  aria-label="Request a new token"
                >
                  Request a new token
                </a>
                <button
                  type="button"
                  onClick={goDashboard}
                  className={cn(
                    "inline-flex items-center justify-center rounded-2xl px-4 py-3 text-sm font-semibold",
                    "border border-gray-200 bg-gray-50 text-gray-800",
                    "hover:bg-gray-100 hover:border-gray-300",
                    "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  )}
                  aria-label="Go to dashboard"
                >
                  Go to dashboard
                </button>
              </div>
            </div>
          ) : null}

          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-gray-500">
              Security: token is removed from the URL immediately after it’s read.
            </div>
            <button
              type="button"
              onClick={goDashboard}
              className={cn(
                "rounded-2xl px-4 py-3 text-sm font-semibold",
                "bg-rose-500/20 border border-rose-400/25 text-emerald-800",
                "hover:bg-slate-600 hover:border-slate-500",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              )}
              aria-label="Continue to dashboard"
            >
              Continue
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}

export default function VerifyPage() {
  // Provide Auth context for useAuth() calls on this route.
  return (
    <AuthProvider redirectOnLogout={false}>
      <VerifyInner />
    </AuthProvider>
  );
}

