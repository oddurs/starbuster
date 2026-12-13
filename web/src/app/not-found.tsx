import Link from "next/link";

export default function NotFound() {
  return (
    <div className="max-w-lg space-y-3 py-12">
      <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
        Page not found
      </h1>
      <p className="text-sm leading-6 text-zinc-600">
        The requested source, report, or route does not exist in this snapshot.
      </p>
      <div className="flex flex-wrap items-center gap-4 pt-2 text-sm">
        <Link href="/" className="font-medium text-blue-700 hover:underline">
          Open catalog
        </Link>
        <Link
          href="/papers"
          className="font-medium text-blue-700 hover:underline"
        >
          Browse papers and reports
        </Link>
      </div>
    </div>
  );
}
