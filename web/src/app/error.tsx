"use client";

import { Button, ButtonLink } from "@/components/ui";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="max-w-lg space-y-3 py-12" role="alert">
      <h1 className="type-page">Unable to load view</h1>
      <p className="text-sm leading-6 text-[var(--ink-secondary)]">
        {error.message ||
          "An unexpected error occurred while reading catalog artifacts."}
      </p>
      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Button variant="primary" size="sm" onClick={() => reset()}>
          Retry
        </Button>
        <ButtonLink href="/catalog" variant="secondary" size="sm">
          Return to catalog
        </ButtonLink>
      </div>
    </div>
  );
}
