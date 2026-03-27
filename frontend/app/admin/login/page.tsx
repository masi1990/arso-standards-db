"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import { useI18n } from "@/lib/i18n/I18nProvider";

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

const AdminLoginSchema = z
  .object({
    email: z.string().trim().email("Enter a valid email address."),
    password: z.string().min(8, "Password must be at least 8 characters."),
    twoFactorCode: z
      .string()
      .trim()
      .optional()
      .or(z.literal(""))
      .refine((v) => !v || /^\d{6}$/.test(v), "2FA code must be 6 digits."),
    rememberMe: z.boolean().default(false),
  })
  .strict();

export type AdminLoginInput = z.infer<typeof AdminLoginSchema>;

type FieldErrors = Partial<Record<keyof AdminLoginInput, string>>;

type AdminLoginOk = {
  ok: true;
  redirectTo?: string;
  twoFactorRequired?: false;
};

type AdminLoginNeeds2FA = {
  ok: false;
  code: "TWO_FACTOR_REQUIRED";
  message?: string;
};

type AdminLoginError = {
  ok: false;
  code?: string;
  message?: string;
  retryAfterSeconds?: number;
};

type AdminLoginResponse = AdminLoginOk | AdminLoginNeeds2FA | AdminLoginError;

function safeJson<T>(value: unknown): T | null {
  if (!value || typeof value !== "object") return null;
  return value as T;
}

function parseRetryAfterSeconds(value: string | null): number | null {
  if (!value) return null;
  const n = Number(value);
  if (Number.isFinite(n) && n >= 0) return n;
  const dt = Date.parse(value);
  if (!Number.isNaN(dt)) {
    const diffMs = dt - Date.now();
    return diffMs > 0 ? Math.ceil(diffMs / 1000) : 0;
  }
  return null;
}

function normalizeServerError(status: number, payload: unknown, retryAfterSeconds: number | null): AdminLoginError {
  const p = safeJson<{ error?: string; message?: string; code?: string; retryAfterSeconds?: number }>(payload);
  return {
    ok: false,
    code: p?.code ?? (status === 429 ? "RATE_LIMITED" : "LOGIN_FAILED"),
    message:
      p?.message ??
      p?.error ??
      (status === 429
        ? "Too many attempts. Please wait and try again."
        : status === 401
          ? "Invalid email, password, or 2FA code."
          : "Login failed. Please try again."),
    retryAfterSeconds: p?.retryAfterSeconds ?? retryAfterSeconds ?? undefined,
  };
}

const AdminLoginCredentialsSchema = AdminLoginSchema.pick({
  email: true,
  password: true,
  rememberMe: true,
});

type AdminLoginCredentialsInput = z.infer<typeof AdminLoginCredentialsSchema>;

const AdminTwoFactorCodeSchema = z
  .object({
    code: z.string().trim().regex(/^\d{6}$/, "2FA code must be 6 digits."),
  })
  .strict();

type AdminTwoFactorCodeInput = z.infer<typeof AdminTwoFactorCodeSchema>;

function createZodResolver<T extends z.ZodTypeAny>(schema: T) {
  return async (values: unknown) => {
    const parsed = schema.safeParse(values);
    if (parsed.success) return { values: parsed.data, errors: {} } as any;

    const errors: Record<string, { type: string; message: string }> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "");
      if (!key) continue;
      errors[key] = { type: issue.code, message: issue.message };
    }
    return { values: {}, errors } as any;
  };
}

type AdminAuthErrorMode = "login" | "verify2fa";

function normalizeAdminAuthError(status: number, payload: unknown, retryAfterSeconds: number | null, mode: AdminAuthErrorMode): string {
  const p = safeJson<{ error?: string; message?: string; code?: string }>(payload);
  const code = p?.code;
  const serverText = typeof p?.error === "string" && p.error.trim() ? p.error : p?.message;

  const isRateLimited =
    status === 429 ||
    code === "ADMIN_LOGIN_RATE_LIMITED" ||
    (typeof code === "string" && code.toUpperCase().includes("RATE_LIMIT"));
  if (isRateLimited) {
    const base = typeof serverText === "string" && serverText.trim() ? serverText : "Too many attempts. Please wait and try again.";
    return retryAfterSeconds != null ? `${base} (Retry in ~${retryAfterSeconds}s)` : base;
  }

  const isLocked =
    status === 423 ||
    code === "ACCOUNT_LOCKED" ||
    code === "ADMIN_ACCOUNT_LOCKED" ||
    (typeof code === "string" && code.toUpperCase().includes("LOCKED"));
  if (isLocked) {
    const base = "Account locked. Please try again later.";
    return retryAfterSeconds != null ? `${base} (Retry in ~${retryAfterSeconds}s)` : base;
  }

  if (status === 401) {
    if (mode === "verify2fa") return "Invalid email, password, or 2FA code.";
    return "Invalid email or password.";
  }

  return typeof serverText === "string" && serverText.trim()
    ? serverText
    : mode === "verify2fa"
      ? "2FA verification failed. Please try again."
      : "Login failed. Please try again.";
}

function isTwoFactorRequiredPayload(payload: unknown): boolean {
  const p = safeJson<{ code?: string; requires2FA?: boolean }>(payload);
  return p?.code === "TWO_FACTOR_REQUIRED" || p?.requires2FA === true;
}

export default function AdminLoginPage() {
  const params = useSearchParams();
  const i18n = useI18n();

  const nextParam = (params.get("next") ?? "").trim();
  const nextPath = React.useMemo(() => {
    // Safety: only allow relative redirects.
    if (nextParam.startsWith("/") && !nextParam.startsWith("//")) return nextParam;
    return "/admin/dashboard";
  }, [nextParam]);

  const loginForm = useForm<AdminLoginCredentialsInput>({
    resolver: createZodResolver(AdminLoginCredentialsSchema) as any,
    defaultValues: {
      email: "",
      password: "",
      rememberMe: false,
    },
  });

  const twoFactorForm = useForm<AdminTwoFactorCodeInput>({
    resolver: createZodResolver(AdminTwoFactorCodeSchema) as any,
    defaultValues: { code: "" },
  });

  const {
    register: registerLogin,
    handleSubmit: handleLoginSubmit,
    formState: { errors: loginErrors },
    getValues: getLoginValues,
  } = loginForm;

  const {
    register: register2FA,
    handleSubmit: handle2FASubmit,
    formState: { errors: twoFactorErrors },
    reset: reset2FA,
  } = twoFactorForm;

  const [state, setState] = React.useState<AdminLoginInput>({
    email: "",
    password: "",
    twoFactorCode: "",
    rememberMe: false,
  });
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [twoFactorRequired, setTwoFactorRequired] = React.useState(false);
  const [twoFactorInfoMessage, setTwoFactorInfoMessage] = React.useState<string | null>(null);
  const [twoFactorError, setTwoFactorError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [twoFactorSubmitting, setTwoFactorSubmitting] = React.useState(false);
  const [pendingLogin, setPendingLogin] = React.useState<AdminLoginCredentialsInput | null>(null);

  const emailRef = React.useRef<HTMLInputElement | null>(null);
  const passwordRef = React.useRef<HTMLInputElement | null>(null);
  const twoFactorRef = React.useRef<HTMLInputElement | null>(null);

  const validate = React.useCallback((input: AdminLoginInput): FieldErrors => {
    const parsed = AdminLoginSchema.safeParse(input);
    if (parsed.success) return {};

    const next: FieldErrors = {};
    for (const issue of parsed.error.issues) {
      const path0 = issue.path[0];
      if (path0 === "email" || path0 === "password" || path0 === "twoFactorCode" || path0 === "rememberMe") {
        next[path0] = issue.message;
      }
    }
    return next;
  }, []);

  const onChange = <K extends keyof AdminLoginInput>(key: K, value: AdminLoginInput[K]) => {
    setState((prev) => ({ ...prev, [key]: value }));
    setServerError(null);
  };

  const focusFirstError = React.useCallback((e: FieldErrors) => {
    if (e.email) emailRef.current?.focus();
    else if (e.password) passwordRef.current?.focus();
    else if (e.twoFactorCode) twoFactorRef.current?.focus();
  }, []);

  const onLoginSubmit = async (values: AdminLoginCredentialsInput) => {
    setServerError(null);
    setTwoFactorError(null);
    setTwoFactorInfoMessage(null);
    setPendingLogin(null);
    setTwoFactorRequired(false);

    setSubmitting(true);
    try {
      const resp = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email: values.email.trim(),
          password: values.password,
          rememberMe: values.rememberMe,
        }),
      });

      const retryAfterSeconds = parseRetryAfterSeconds(resp.headers.get("retry-after"));
      const data = (await resp.json().catch(() => null)) as unknown;

      if (resp.ok) {
        const ok = safeJson<AdminLoginOk>(data);
        const target =
          ok?.redirectTo && ok.redirectTo.startsWith("/") && !ok.redirectTo.startsWith("//") ? ok.redirectTo : nextPath;
        // Full navigation so the first `/admin/*` request includes the new session cookie and the
        // server layout re-runs with `AdminLayoutClient` (client `router.push` can skip chrome until refresh).
        window.location.assign(target);
        return;
      }

      if (isTwoFactorRequiredPayload(data)) {
        setTwoFactorRequired(true);
        setPendingLogin(values);
        setTwoFactorInfoMessage(
          safeJson<{ message?: string }>(data)?.message ?? "Two-factor authentication is required. Enter the 6-digit code to continue.",
        );
        reset2FA({ code: "" });
        return;
      }

      setServerError(normalizeAdminAuthError(resp.status, data, retryAfterSeconds, "login"));
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const onVerify2FASubmit = async (values: AdminTwoFactorCodeInput) => {
    setTwoFactorError(null);
    setTwoFactorSubmitting(true);

    const credentials =
      pendingLogin ?? {
        email: getLoginValues("email"),
        password: getLoginValues("password"),
        rememberMe: getLoginValues("rememberMe"),
      };

    try {
      // Preferred: dedicated verification endpoint.
      let resp = await fetch("/api/admin/verify-2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email: credentials.email.trim(),
          password: credentials.password,
          twoFactorCode: values.code,
          rememberMe: credentials.rememberMe,
        }),
      });

      // Fallback: current backend verifies 2FA inside POST /api/admin/login.
      if (resp.status === 404) {
        resp = await fetch("/api/admin/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            email: credentials.email.trim(),
            password: credentials.password,
            twoFactorCode: values.code,
            rememberMe: credentials.rememberMe,
          }),
        });
      }

      const retryAfterSeconds = parseRetryAfterSeconds(resp.headers.get("retry-after"));
      const data = (await resp.json().catch(() => null)) as unknown;

      if (resp.ok) {
        const ok = safeJson<AdminLoginOk>(data);
        setTwoFactorRequired(false);
        setPendingLogin(null);
        reset2FA({ code: "" });
        const target =
          ok?.redirectTo && ok.redirectTo.startsWith("/") && !ok.redirectTo.startsWith("//") ? ok.redirectTo : nextPath;
        window.location.assign(target);
        return;
      }

      if (isTwoFactorRequiredPayload(data)) {
        setTwoFactorInfoMessage(
          safeJson<{ message?: string }>(data)?.message ?? "Two-factor authentication is required. Enter the 6-digit code to continue.",
        );
        setTwoFactorError("2FA challenge still pending. Please try again.");
        return;
      }

      setTwoFactorError(normalizeAdminAuthError(resp.status, data, retryAfterSeconds, "verify2fa"));
    } catch (err) {
      setTwoFactorError(err instanceof Error ? err.message : "Network error. Please try again.");
    } finally {
      setTwoFactorSubmitting(false);
    }
  };

  const passwordHelpId = "admin-password-help";

  return (
    <main className="min-h-screen" id="main">
      <div className="mx-auto w-full max-w-md px-4 py-10">
        <div className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-8">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold tracking-wide text-gray-500">{i18n.t("admin.label")}</div>
              <h1 className="mt-2 text-2xl font-semibold text-gray-900">{i18n.t("admin.signIn")}</h1>
              <p className="mt-2 text-sm text-gray-600">
                Welcome to the ARSO Admin Portal. Please enter your credentials to continue.
              </p>
            </div>
            <div className="flex flex-col items-end gap-2">
              <LanguageSwitcher />
            
            </div>
          </div>

          {serverError ? (
            <div
              className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-800"
              role="alert"
              aria-live="assertive"
            >
              <div className="text-xs font-semibold uppercase tracking-wide text-red-700">Error</div>
              <div className="mt-1">{serverError}</div>
            </div>
          ) : null}

          <form onSubmit={handleLoginSubmit(onLoginSubmit)} className="mt-5 space-y-4" aria-label="Admin login form">
            <div>
              <label className="text-xs font-semibold text-gray-600" htmlFor="admin-email">
                {i18n.t("admin.email")} <span className="text-gray-500">*</span>
              </label>
              <input
                id="admin-email"
                {...registerLogin("email")}
                className={cn(
                  "mt-1 w-full rounded-2xl border bg-gray-50 px-3 py-2 text-sm text-gray-900",
                  "outline-none focus:ring-2 focus:ring-slate-400",
                  loginErrors.email ? "border-red-300" : "border-gray-200 focus:border-gray-300",
                )}
                placeholder="admin@company.com"
                inputMode="email"
                autoComplete="username"
                aria-invalid={Boolean(loginErrors.email)}
                aria-describedby={loginErrors.email ? "admin-email-error" : undefined}
                required
                disabled={submitting || twoFactorRequired}
              />
              {loginErrors.email?.message ? (
                <div id="admin-email-error" className="mt-1 text-xs text-red-600">
                  {loginErrors.email.message}
                </div>
              ) : null}
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600" htmlFor="admin-password">
                {i18n.t("admin.password")} <span className="text-gray-500">*</span>
              </label>
              <input
                id="admin-password"
                {...registerLogin("password")}
                className={cn(
                  "mt-1 w-full rounded-2xl border bg-gray-50 px-3 py-2 text-sm text-gray-900",
                  "outline-none focus:ring-2 focus:ring-slate-400",
                  loginErrors.password ? "border-red-300" : "border-gray-200 focus:border-gray-300",
                )}
                placeholder="••••••••••••"
                type="password"
                autoComplete="current-password"
                aria-invalid={Boolean(loginErrors.password)}
                aria-describedby={cn(loginErrors.password ? "admin-password-error" : undefined, passwordHelpId) || undefined}
                required
                disabled={submitting || twoFactorRequired}
              />
              <div id={passwordHelpId} className="mt-1 text-xs text-gray-500">
                {i18n.t("admin.passwordHelp")}
              </div>
              {loginErrors.password?.message ? (
                <div id="admin-password-error" className="mt-1 text-xs text-red-600">
                  {loginErrors.password.message}
                </div>
              ) : null}
            </div>

            <div className="flex items-center justify-between gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-gray-600">
                <input
                  type="checkbox"
                  {...registerLogin("rememberMe")}
                  className="h-4 w-4 accent-slate-600"
                  disabled={submitting || twoFactorRequired}
                />
                {i18n.t("admin.rememberMe")}
              </label>
              <a
                href="/admin/forgot-password"
                className="rounded-xl px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-100 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
              >
                {i18n.t("admin.forgotPassword")}
              </a>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className={cn(
                "inline-flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold",
                "bg-slate-700 border border-slate-600 text-white",
                "hover:bg-slate-600 hover:border-slate-500",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                "disabled:opacity-60 disabled:cursor-not-allowed",
                "transition-all duration-200 ease-out",
              )}
              aria-label="Sign in as admin"
            >
              {submitting ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-gray-200 border-t-slate-600" aria-hidden />
                  {i18n.t("admin.signingIn")}
                </>
              ) : (
                i18n.t("admin.signIn")
              )}
            </button>

            <div className="flex items-center justify-end gap-3 text-[11px] text-gray-500">
              <div className="shrink-0">{i18n.t("admin.needAccess")}</div>
            </div>
          </form>
        </div>
      </div>

      {twoFactorRequired ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Two-factor authentication">
          <div className="w-full max-w-md rounded-3xl border border-gray-200 bg-white p-6 shadow-lg sm:p-8">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold tracking-wide text-gray-500">{i18n.t("admin.label")}</div>
                <h2 className="mt-2 text-xl font-semibold text-gray-900">Two-factor authentication</h2>
                <p className="mt-2 text-sm text-gray-600">{twoFactorInfoMessage ?? "Enter the 6-digit code from your authenticator."}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTwoFactorRequired(false);
                  setTwoFactorError(null);
                  setTwoFactorInfoMessage(null);
                  setPendingLogin(null);
                  reset2FA({ code: "" });
                }}
                className="rounded-xl px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-100 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                aria-label="Cancel 2FA"
                disabled={twoFactorSubmitting}
              >
                {i18n.t("common.close")}
              </button>
            </div>

            {twoFactorError ? (
              <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-800" role="alert" aria-live="assertive">
                <div className="text-xs font-semibold uppercase tracking-wide text-red-700">Error</div>
                <div className="mt-1">{twoFactorError}</div>
              </div>
            ) : null}

            <form onSubmit={handle2FASubmit(onVerify2FASubmit)} className="mt-5 space-y-4" aria-label="2FA verification form">
              <div>
                <label className="text-xs font-semibold text-gray-600" htmlFor="admin-2fa">
                  {i18n.t("admin.twoFactorCode")} <span className="text-gray-500">*</span>
                </label>
                <input
                  id="admin-2fa"
                  {...register2FA("code")}
                  className={cn(
                    "mt-1 w-full rounded-2xl border bg-gray-50 px-3 py-2 text-sm text-gray-900",
                    "outline-none focus:ring-2 focus:ring-slate-400",
                    twoFactorErrors.code ? "border-red-300" : "border-gray-200 focus:border-gray-300",
                  )}
                  placeholder="123456"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-invalid={Boolean(twoFactorErrors.code)}
                  aria-describedby={twoFactorErrors.code ? "admin-2fa-error" : undefined}
                  required
                  disabled={twoFactorSubmitting}
                  autoFocus
                />
                {twoFactorErrors.code?.message ? (
                  <div id="admin-2fa-error" className="mt-1 text-xs text-red-600">
                    {twoFactorErrors.code.message}
                  </div>
                ) : (
                  <div className="mt-1 text-xs text-gray-500">Enter the 6-digit code from your authenticator.</div>
                )}
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setTwoFactorRequired(false);
                    setTwoFactorError(null);
                    setTwoFactorInfoMessage(null);
                    setPendingLogin(null);
                    reset2FA({ code: "" });
                  }}
                  className={cn(
                    "w-full rounded-2xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700",
                    "hover:bg-gray-100 hover:border-gray-300",
                    "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  )}
                  disabled={twoFactorSubmitting}
                >
                  {i18n.t("common.close")}
                </button>
                <button
                  type="submit"
                  disabled={twoFactorSubmitting}
                  className={cn(
                    "inline-flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold",
                    "bg-slate-700 border border-slate-600 text-white",
                    "hover:bg-slate-600 hover:border-slate-500",
                    "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                    "disabled:opacity-60 disabled:cursor-not-allowed",
                    "transition-all duration-200 ease-out",
                  )}
                  aria-label="Verify 2FA code"
                >
                  {twoFactorSubmitting ? (
                    <>
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-gray-200 border-t-slate-600" aria-hidden />
                      Verifying…
                    </>
                  ) : (
                    "Verify"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </main>
  );
}

