"use client";

import * as React from "react";

import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import { useI18n } from "@/lib/i18n/I18nProvider";

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

export default function AdminForgotPasswordPage() {
  const i18n = useI18n();
  const [email, setEmail] = React.useState("");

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
          <p className="mt-2 text-sm text-gray-600">
            {i18n.t("admin.resetPasswordDesc")}
          </p>

          <div className="mt-5 space-y-3">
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

            <div className="rounded-2xl border border-gray-200 bg-gray-50 px-3 py-3 text-xs text-gray-600">
              <div className="font-semibold text-gray-700">{i18n.t("admin.resetSecurityReqTitle")}</div>
              <ul className="mt-2 space-y-1">
                <li>- {i18n.t("admin.resetSecurityReq1")}</li>
                <li>- {i18n.t("admin.resetSecurityReq2")}</li>
                <li>- {i18n.t("admin.resetSecurityReq3")}</li>
              </ul>
            </div>

            <a
              href="/admin/login"
              className="inline-flex w-full items-center justify-center rounded-2xl px-4 py-3 text-sm font-semibold bg-slate-700 border border-slate-600 text-white hover:bg-slate-600 hover:border-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            >
              {i18n.t("admin.backToSignIn")}
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}

