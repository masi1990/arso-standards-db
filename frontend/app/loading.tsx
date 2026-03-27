export default function Loading() {
  return (
    <main className="min-h-screen bg-[#fafafa] px-6 py-12">
      <div
        className="mx-auto max-w-xl rounded-2xl border border-gray-200 bg-white p-6 shadow-sm"
      >
        <div className="font-semibold text-gray-900">Loading…</div>
        <div className="mt-2 text-gray-600">Fetching data and preparing the page.</div>
      </div>
    </main>
  );
}
