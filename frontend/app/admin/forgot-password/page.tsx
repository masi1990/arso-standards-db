"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import { useI18n } from "@/lib/i18n/I18nProvider";

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

export default function AdminForgotPasswordPage() {
  const i18n = useI18n();
  const params = useSearchParams();
  const emailParam = params.get("email");
  const [email, setEmail] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const e = (emailParam ?? "").trim();
    if (e) setEmail(e);
  }, [emailParam]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = email.trim();
    if (!trimmed) {
      setError(i18n.t("admin.emailRequired"));
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (!res.ok || !data?.ok) {
        setError(typeof data?.message === "string" ? data.message : i18n.t("common.error"));
        return;
      }
      setDone(true);
    } catch {
      setError(i18n.t("common.error"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen" id="main">
      <div className="mx-auto w-full max-w-md px-4 py-10">
        <div className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-8">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-semibold tracking-wide text-gray-500">{i18n.t("admin.label")}</div>
              <h1 className="mt-2 text-2xl font-semibold text-gray-900">{i18n.t("admin.resetPasswordTitle")}</h1>
            </div>
            <LanguageSwitcher />
          </div>
          <p className="mt-2 text-sm text-gray-600">{i18n.t("admin.resetPasswordDesc")}</p>

          {done ? (
            <p className="mt-5 text-sm text-gray-800">{i18n.t("admin.forgotPasswordSuccess")}</p>
          ) : (
            <form className="mt-5 space-y-3" onSubmit={(e) => void onSubmit(e)}>
              <div>
                <label className="text-xs font-semibold text-gray-600" htmlFor="admin-reset-email">
                  {i18n.t("admin.email")}
                </label>
                <input
                  id="admin-reset-email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={cn(
                    "mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900",
                    "outline-none focus:ring-2 focus:ring-slate-400 focus:border-gray-300",
                  )}
                  placeholder="admin@company.com"
                  inputMode="email"
                  autoComplete="email"
                />
              </div>

              {error ? <p className="text-sm text-red-600">{error}</p> : null}

              <button
                type="submit"
                disabled={submitting}
                className={cn(
                  "inline-flex w-full items-center justify-center rounded-2xl px-4 py-3 text-sm font-semibold",
                  "bg-slate-800 text-white hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  submitting && "opacity-60 pointer-events-none",
                )}
              >
                {submitting ? i18n.t("admin.sendingReset") : i18n.t("admin.sendResetLink")}
              </button>
            </form>
          )}

          <div className="mt-5 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-3 text-xs text-gray-600">
            <div className="font-semibold text-gray-700">{i18n.t("admin.resetSecurityReqTitle")}</div>
            <ul className="mt-2 space-y-1">
              <li>- {i18n.t("admin.resetSecurityReq1")}</li>
              <li>- {i18n.t("admin.resetSecurityReq2")}</li>
              <li>- {i18n.t("admin.resetSecurityReq3")}</li>
            </ul>
          </div>

          <Link
            href="/admin/login"
            className="mt-4 inline-flex w-full items-center justify-center rounded-2xl px-4 py-3 text-sm font-semibold bg-slate-700 border border-slate-600 text-white hover:bg-slate-600 hover:border-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            {i18n.t("admin.backToSignIn")}
          </Link>
        </div>
      </div>
    </main>
  );
}
