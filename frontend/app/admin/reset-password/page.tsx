"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import { useI18n } from "@/lib/i18n/I18nProvider";

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

export default function AdminResetPasswordPage() {
  const i18n = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const tokenParam = params.get("token");
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);

  const token = (tokenParam ?? "").trim();

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!token) {
      setError(i18n.t("admin.resetTokenMissing"));
      return;
    }
    if (password !== confirm) {
      setError(i18n.t("admin.resetPasswordMismatch"));
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/reset-password/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; message?: string; code?: string } | null;
      if (!res.ok || !data?.ok) {
        setError(typeof data?.message === "string" ? data.message : i18n.t("common.error"));
        return;
      }
      setDone(true);
      window.setTimeout(() => {
        router.push("/admin/login");
      }, 2000);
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
              <h1 className="mt-2 text-2xl font-semibold text-gray-900">{i18n.t("admin.setNewPasswordTitle")}</h1>
            </div>
            <LanguageSwitcher />
          </div>
          <p className="mt-2 text-sm text-gray-600">{i18n.t("admin.setNewPasswordDesc")}</p>

          {done ? (
            <p className="mt-5 text-sm font-medium text-emerald-700">{i18n.t("admin.resetPasswordSuccess")}</p>
          ) : (
            <form className="mt-5 space-y-3" onSubmit={(e) => void onSubmit(e)}>
              {!token ? (
                <p className="text-sm text-red-600">{i18n.t("admin.resetTokenMissing")}</p>
              ) : null}
              <div>
                <label className="text-xs font-semibold text-gray-600" htmlFor="admin-new-password">
                  {i18n.t("admin.password")}
                </label>
                <input
                  id="admin-new-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  className={cn(
                    "mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900",
                    "outline-none focus:ring-2 focus:ring-slate-400 focus:border-gray-300",
                  )}
                />
                <p className="mt-1 text-xs text-gray-500">{i18n.t("admin.passwordHelp")}</p>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600" htmlFor="admin-confirm-password">
                  {i18n.t("admin.confirmPassword")}
                </label>
                <input
                  id="admin-confirm-password"
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  className={cn(
                    "mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900",
                    "outline-none focus:ring-2 focus:ring-slate-400 focus:border-gray-300",
                  )}
                />
              </div>
              {error ? <p className="text-sm text-red-600">{error}</p> : null}
              <button
                type="submit"
                disabled={submitting || !token}
                className={cn(
                  "inline-flex w-full items-center justify-center rounded-2xl px-4 py-3 text-sm font-semibold",
                  "bg-slate-800 text-white hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  (submitting || !token) && "opacity-60 pointer-events-none",
                )}
              >
                {submitting ? i18n.t("admin.savingPassword") : i18n.t("admin.saveNewPassword")}
              </button>
            </form>
          )}

          <div className="mt-4">
            <Link
              href="/admin/login"
              className="inline-flex w-full items-center justify-center rounded-2xl px-4 py-3 text-sm font-semibold bg-slate-100 border border-slate-200 text-slate-900 hover:bg-slate-50"
            >
              {i18n.t("admin.backToSignIn")}
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
