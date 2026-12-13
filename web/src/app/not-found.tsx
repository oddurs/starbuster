import { ButtonLink } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="max-w-lg space-y-3 py-12">
      <h1 className="type-page">Page not found</h1>
      <p className="text-sm leading-6 text-[var(--ink-secondary)]">
        The requested source, report, or route does not exist in this snapshot.
      </p>
      <div className="flex flex-wrap items-center gap-3 pt-2">
        <ButtonLink href="/catalog" variant="primary" size="sm">
          Open catalog
        </ButtonLink>
        <ButtonLink href="/papers" variant="secondary" size="sm">
          Browse papers and reports
        </ButtonLink>
      </div>
    </div>
  );
}
