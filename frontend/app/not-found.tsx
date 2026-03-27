import Link from "next/link";

export default function NotFound() {
  return (
    <main className="min-h-screen bg-[#fafafa] px-6 py-12">
      <div className="mx-auto max-w-lg rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold text-gray-900">404 — Page not found</h1>
        <p className="mt-2 text-gray-600">
          The page you&apos;re looking for doesn&apos;t exist or has moved.
        </p>
        <p className="mt-4">
          <Link
            href="/"
            className="font-semibold text-slate-600 underline hover:text-slate-800"
          >
            Go back home
          </Link>
        </p>
      </div>
    </main>
  );
}
