"use client";

import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="max-w-lg space-y-3 py-12" role="alert">
      <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
        Unable to load view
      </h1>
      <p className="text-sm leading-6 text-zinc-600">
        {error.message || "An unexpected error occurred while reading catalog artifacts."}
      </p>
      <div className="flex flex-wrap items-center gap-4 pt-2 text-sm">
        <button
          type="button"
          onClick={() => reset()}
          className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
        >
          Retry
        </button>
        <Link href="/" className="font-medium text-blue-700 hover:underline">
          Return to catalog
        </Link>
      </div>
    </div>
  );
}
