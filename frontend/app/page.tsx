"use client";

import * as React from "react";

import { AuthProvider, useAuth } from "@/hooks/useAuth";

type FormState = {
  name: string;
  email: string;
  phone: string;
  country: string;
  consent: boolean;
};

type FormErrors = Partial<Record<keyof FormState, string>>;

function cn(...parts: Array<string | undefined | false | null>) {
  return parts.filter(Boolean).join(" ");
}

function isEmail(value: string) {
  const v = value.trim();
  // Simple, robust-enough email check for UI validation.
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = React.useState(false);
  React.useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(Boolean(m.matches));
    onChange();
    m.addEventListener?.("change", onChange);
    return () => m.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

function useInView<T extends HTMLElement>(opts?: { rootMargin?: string; threshold?: number }) {
  const ref = React.useRef<T | null>(null);
  const [inView, setInView] = React.useState(false);
  const reduced = usePrefersReducedMotion();

  React.useEffect(() => {
    if (reduced) {
      setInView(true);
      return;
    }
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }

    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setInView(true);
      },
      { rootMargin: opts?.rootMargin ?? "0px 0px -10% 0px", threshold: opts?.threshold ?? 0.12 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [opts?.rootMargin, opts?.threshold, reduced]);

  return { ref, inView };
}

function Section({
  eyebrow,
  title,
  desc,
  children,
}: {
  eyebrow?: string;
  title: string;
  desc?: string;
  children: React.ReactNode;
}) {
  const { ref, inView } = useInView<HTMLDivElement>({ rootMargin: "0px 0px -12% 0px" });
  return (
    <section
      ref={ref}
      className={cn(
        "rounded-3xl border border-gray-200 bg-white p-6 sm:p-8 shadow-sm",
        "transition-all duration-700 ease-out",
        inView ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3",
      )}
      aria-label={title}
    >
      {eyebrow ? <div className="text-xs font-semibold tracking-wide text-gray-500">{eyebrow}</div> : null}
      <h2 className="mt-2 text-xl font-semibold text-gray-900">{title}</h2>
      {desc ? <p className="mt-2 text-sm leading-relaxed text-gray-600">{desc}</p> : null}
      <div className="mt-5">{children}</div>
    </section>
  );
}

function TokenRequestForm() {
  const auth = useAuth();

  const [state, setState] = React.useState<FormState>({
    name: "",
    email: "",
    phone: "",
    country: "",
    consent: false,
  });
  const [errors, setErrors] = React.useState<FormErrors>({});
  const [submitted, setSubmitted] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [needsTokenNotice, setNeedsTokenNotice] = React.useState(false);

  const validate = React.useCallback((s: FormState): FormErrors => {
    const e: FormErrors = {};
    if (s.name.trim().length < 2) e.name = "Please enter at least 2 characters.";
    if (!isEmail(s.email)) e.email = "Please enter a valid email address.";
    if (s.country.trim().length < 2) e.country = "Please enter your country.";
    if (!s.consent) e.consent = "Consent is required to request access.";
    return e;
  }, []);

  const canSubmit = React.useMemo(() => {
    const e = validate(state);
    return Object.keys(e).length === 0 && !auth.loading;
  }, [auth.loading, state, validate]);

  const onChange = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setState((prev) => ({ ...prev, [key]: value }));
    setSubmitted(false);
    setServerError(null);
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    const nextErrors = validate(state);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    try {
      await auth.requestToken(state.name.trim(), state.email.trim(), state.country.trim());
      setSubmitted(true);
    } catch (err) {
      setSubmitted(false);
      setServerError(err instanceof Error ? err.message : "Failed to submit token request.");
    }
  };

  const { ref, inView } = useInView<HTMLDivElement>({ rootMargin: "0px 0px -8% 0px" });

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const syncFromHash = () => {
      setNeedsTokenNotice(window.location.hash === "#request");
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  return (
    <div
      ref={ref}
      className={cn(
        "rounded-3xl border bg-white p-6 sm:p-7 shadow-sm",
        needsTokenNotice ? "border-red-400 ring-2 ring-red-100" : "border-gray-200",
        "transition-all duration-700 ease-out",
        inView ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3",
      )}
      aria-label="Token request form"
    >
      {needsTokenNotice ? (
        <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          <div className="text-xs font-semibold uppercase tracking-wide text-red-700">Access required</div>
          <div className="mt-1">No valid token found. Please request one to continue to the dashboard.</div>
        </div>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="text-xs font-semibold tracking-wide text-gray-500">Request access</div>
          <h3 className="mt-2 text-lg font-semibold text-gray-900">Get a secure session token</h3>
          <p className="mt-1 text-sm text-gray-600">
            Use your token to search standards and generate reports. We’ll email you a secure link valid for 72 hours.
          </p>
        </div>
        <div className="text-[11px] text-gray-500">
          Protected access • Session refresh
        </div>
      </div>

      {serverError ? (
        <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          <div className="text-xs font-semibold uppercase tracking-wide text-red-700">Error</div>
          <div className="mt-1">{serverError}</div>
        </div>
      ) : null}

      {submitted ? (
          <div
          className={cn(
            "mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800",
            "transition-all duration-300 ease-out",
          )}
          role="status"
          aria-live="polite"
        >
          <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Success</div>
          <div className="mt-1">
            Request submitted. If configured, you’ll receive a magic link shortly.
          </div>
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="mt-4 space-y-4" aria-label="Request token">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-gray-700" htmlFor="token-name">
              Name <span className="text-gray-500">*</span>
            </label>
            <input
              id="token-name"
              value={state.name}
              onChange={(e) => onChange("name", e.target.value)}
              className={cn(
                "mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900",
                "outline-none focus:ring-2 focus:ring-slate-400 focus:border-gray-300",
              )}
              placeholder="Your name"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? "token-name-error" : undefined}
              minLength={2}
              required
            />
            {errors.name ? (
              <div id="token-name-error" className="mt-1 text-xs text-red-600">
                {errors.name}
              </div>
            ) : null}
          </div>

          <div>
            <label className="text-xs font-semibold text-gray-700" htmlFor="token-email">
              Email <span className="text-gray-500">*</span>
            </label>
            <input
              id="token-email"
              value={state.email}
              onChange={(e) => onChange("email", e.target.value)}
              className={cn(
                "mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900",
                "outline-none focus:ring-2 focus:ring-slate-400 focus:border-gray-300",
              )}
              placeholder="name@company.com"
              inputMode="email"
              autoComplete="email"
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? "token-email-error" : undefined}
              required
            />
            {errors.email ? (
              <div id="token-email-error" className="mt-1 text-xs text-red-600">
                {errors.email}
              </div>
            ) : null}
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-gray-700" htmlFor="token-phone">
            Phone <span className="text-gray-400">(optional)</span>
          </label>
          <input
            id="token-phone"
            value={state.phone}
            onChange={(e) => onChange("phone", e.target.value)}
            className={cn(
              "mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900",
              "outline-none focus:ring-2 focus:ring-slate-400 focus:border-gray-300",
            )}
            placeholder="+213 …"
            inputMode="tel"
            autoComplete="tel"
          />
        </div>

        <div>
          <label className="text-xs font-semibold text-gray-700" htmlFor="token-country">
            Country <span className="text-gray-500">*</span>
          </label>
          <input
            id="token-country"
            value={state.country}
            onChange={(e) => onChange("country", e.target.value)}
            className={cn(
              "mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900",
              "outline-none focus:ring-2 focus:ring-slate-400 focus:border-gray-300",
            )}
            placeholder="e.g., Algeria"
            autoComplete="country-name"
            aria-invalid={Boolean(errors.country)}
            aria-describedby={errors.country ? "token-country-error" : undefined}
            required
          />
          {errors.country ? (
            <div id="token-country-error" className="mt-1 text-xs text-red-600">
              {errors.country}
            </div>
          ) : null}
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-3">
          <input
            type="checkbox"
            checked={state.consent}
            onChange={(e) => onChange("consent", e.target.checked)}
            className="mt-1 h-5 w-5 accent-slate-600"
            aria-invalid={Boolean(errors.consent)}
            aria-describedby={errors.consent ? "token-consent-error" : undefined}
          />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-gray-800">
              I consent to the processing of my information for access provisioning.
              <span className="text-gray-500"> *</span>
            </div>
            <div className="mt-1 text-xs text-gray-500">
              We use your details only to issue and manage secure access tokens.
            </div>
            {errors.consent ? (
              <div id="token-consent-error" className="mt-1 text-xs text-red-600">
                {errors.consent}
              </div>
            ) : null}
          </div>
        </label>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-gray-500">
            By continuing you agree to receive a one-time access email.
          </div>
          <button
            type="submit"
            disabled={!canSubmit}
            className={cn(
              "inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold",
              canSubmit
                ? "bg-slate-700 border border-slate-600 text-white"
                : "border border-gray-200 bg-gray-100 text-gray-500",
              "hover:bg-slate-600 hover:border-slate-500",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              "disabled:opacity-50 disabled:cursor-not-allowed",
              "transition-all duration-200 ease-out",
            )}
            aria-label="Submit token request"
          >
            {auth.loading ? (
              <>
                <span
                  className="h-4 w-4 animate-spin rounded-full border-2 border-gray-200 border-t-slate-600"
                  aria-hidden
                />
                Submitting…
              </>
            ) : (
              "Request token"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

function LandingPageInner() {
  const hero = useInView<HTMLDivElement>({ rootMargin: "0px 0px -20% 0px", threshold: 0.08 });

  return (
    <main className="min-h-screen">
      <div className="relative overflow-hidden">
        <div className="absolute inset-0">
          <div className="absolute -top-40 left-1/2 h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-gray-200/60 blur-3xl" />
          <div className="absolute -bottom-52 right-[-80px] h-[560px] w-[560px] rounded-full bg-gray-200/40 blur-3xl" />
        </div>

        <header className="sticky top-0 z-40 border-b border-gray-200/80 bg-white/95 backdrop-blur">
          <div className="relative mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-gray-200 bg-white shadow-sm">
                <span className="text-sm font-extrabold text-slate-600" aria-hidden>
                  A
                </span>
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-gray-900">ARSO Standards</div>
                <div className="text-xs text-gray-500">Search • Tariff mappings • Reports</div>
              </div>
            </div>
            <nav className="flex items-center gap-2 sm:gap-3" aria-label="Primary">
              {[
                ["How it works", "#how"],
                ["Request access", "#request"],
              ].map(([label, href]) => (
                <a
                  key={href}
                  href={href}
                  className="rounded-xl px-2 py-2 text-[11px] font-semibold text-gray-700 hover:bg-gray-100 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 sm:px-3 sm:text-xs"
                >
                  {label}
                </a>
              ))}
              <a
                href="/admin/login"
                className="ml-2 rounded-2xl border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-50 hover:border-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 shadow-sm"
                onClick={(e) => {
                  // From `/#request` (hash-only URL), the App Router can fail to leave `/` on a plain
                  // same-origin `<a>` click. Full navigation reliably loads `/admin/login` and drops the hash.
                  e.preventDefault();
                  window.location.assign("/admin/login");
                }}
              >
                Admin login
              </a>
            </nav>
          </div>
        </header>

        <section className="relative mx-auto w-full max-w-7xl px-4 pb-10 pt-20 sm:pt-24">
          <div
            ref={hero.ref}
            className={cn(
              "grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-start",
              "transition-all duration-700 ease-out",
              hero.inView ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3",
            )}
          >
            <div className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-8 shadow-sm">
              <div className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-[11px] font-semibold text-gray-600">
                <span className="h-2 w-2 rounded-full bg-slate-500" aria-hidden />
                Jer intelligence
              </div>

              <h1 className="mt-4 text-3xl font-semibold leading-tight text-gray-900 sm:text-4xl">
              African Standards Mapping to the East Africa Community (EAC) Schedule tariff lines submitted to the African Continental Free Trade Area (AfCFTA)
              </h1>
              <p className="mt-4 text-sm leading-relaxed text-gray-600">
              A MODERN PORTAL THAT MAPS AFRICAN ARS STANDARDS TO EAC PROVISIONAL SCHEDULE OF TARIFF CONCESSIONS FOR THE AFRICAN CONTINENTAL FREE TRADE AREA (AFCFTA): CATEGORY A PRODUCTS.
              </p>

              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
                <a
                  href="/dashboard"
                  className={cn(
                    "inline-flex items-center justify-center rounded-2xl px-4 py-3 text-sm font-semibold",
                    "bg-slate-700 border border-slate-600 text-white",
                    "hover:bg-slate-600 hover:border-slate-500",
                    "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  )}
                  aria-label="Go to dashboard"
                >
                  Open dashboard
                </a>
                <a
                  href="#request"
                  className={cn(
                    "inline-flex items-center justify-center rounded-2xl px-4 py-3 text-sm font-semibold",
                    "border border-gray-200 bg-white text-gray-800",
                    "hover:bg-gray-50 hover:border-gray-300",
                    "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
                  )}
                  aria-label="Request access token"
                >
                  Request access
                </a>
              </div>

            </div>

            <div id="request" className="scroll-mt-32 lg:pt-1">
              <TokenRequestForm />
            </div>
          </div>
        </section>
      </div>

      <div className="mx-auto w-full max-w-7xl space-y-6 px-4 pb-14">
        <div id="how" />
        <Section
          eyebrow="How it works"
          title="From selection to report in four steps"
          desc="AFRICAN ORGANISATION FOR STANDARDISATION (ARSO) STANDARDS AND EAC TARIFF MAPPING PORTAL"
        >
          <ol className="grid grid-cols-1 gap-3 md:grid-cols-4">
            {[
              { n: "1", t: "Request access", d: "Get a session token via email to access the dashboard." },
              { n: "2", t: "Search & filter", d: "Use search, categories, and SHS filters to narrow results." },
              { n: "3", t: "Select standards", d: "Pick the relevant standards and inspect tariff mappings." },
              { n: "4", t: "Generate report", d: "Create a report and download." },
            ].map((s) => (
              <li key={s.n} className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
                <div className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-300 bg-slate-100 text-sm font-extrabold text-slate-700">
                  {s.n}
                </div>
                <div className="mt-3 text-sm font-semibold text-gray-900">{s.t}</div>
                <p className="mt-2 text-sm leading-relaxed text-gray-600">{s.d}</p>
              </li>
            ))}
          </ol>
        </Section>

        <footer className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-8 shadow-sm" aria-label="Footer">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <div>
              <div className="text-sm font-semibold text-gray-900">ARSO Standards</div>
              <div className="mt-2 text-sm text-gray-600">
                A standards and tariff mapping portal.
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold tracking-wide text-gray-700">Contact</div>
              <div className="mt-2 text-sm text-gray-600">
                Email: <span className="font-semibold text-gray-800">jerutom@ars-oran.org</span>
              </div>
              <div className="mt-1 text-sm text-gray-600">
                Phone: <span className="font-semibold text-gray-800">+213 000 000 000</span>
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold tracking-wide text-gray-700">Notes</div>
              <div className="mt-2 text-sm text-gray-600">
                Access is token-based.
              </div>
            </div>
          </div>
          <div className="mt-6 border-t border-gray-200 pt-4 text-xs text-gray-500">
            ©Jer Intelligence {new Date().getFullYear()} ARSO Central Secretariat. All rights reserved.
          </div>
        </footer>
      </div>
    </main>
  );
}

export default function HomePage() {
  return (
    <AuthProvider redirectOnLogout={false}>
      <div id="main">
        <LandingPageInner />
      </div>
    </AuthProvider>
  );
}

