"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, X } from "lucide-react";

interface StarNameEditorProps {
  sourceId: string;
  initialName: string | null;
}

export function StarNameEditor({
  sourceId,
  initialName,
}: StarNameEditorProps) {
  const router = useRouter();
  const [name, setName] = useState<string | null>(initialName);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(initialName ?? "");
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const submitName = async (nextValue: string | null) => {
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/discoveries/${sourceId}/name`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ custom_name: nextValue }),
      });
      const payload = (await res.json()) as {
        custom_name?: string | null;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(payload.error ?? `HTTP ${res.status}`);
      }
      const saved = payload.custom_name ?? null;
      setName(saved);
      setDraft(saved ?? "");
      setEditing(false);
      setStatusMsg(saved ? "Saved" : "Cleared");
      router.refresh();
      window.setTimeout(() => setStatusMsg(null), 2200);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitName(draft);
        }}
        className="mt-2 flex flex-wrap items-center gap-2"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={64}
          placeholder="Custom label (max 64 characters)..."
          aria-label="Custom discovery label"
          autoFocus
          className="w-64 rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none sm:w-80"
        />
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
        >
          <Check className="h-3.5 w-3.5" />
          <span>{saving ? "Saving" : "Save"}</span>
        </button>
        {name ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void submitName("")}
            className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-60"
          >
            Clear
          </button>
        ) : null}
        <button
          type="button"
          disabled={saving}
          onClick={() => {
            setDraft(name ?? "");
            setEditing(false);
            setErrorMsg(null);
          }}
          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
        >
          <X className="h-3.5 w-3.5" />
          <span>Cancel</span>
        </button>
        {errorMsg ? (
          <span className="text-xs text-red-700">{errorMsg}</span>
        ) : null}
      </form>
    );
  }

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
      {name ? (
        <span className="font-medium text-zinc-800">{name}</span>
      ) : null}
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="inline-flex items-center gap-1 text-zinc-500 hover:text-blue-700"
      >
        <Pencil className="h-3 w-3" />
        <span>{name ? "Rename" : "Add label"}</span>
      </button>
      {statusMsg ? (
        <span className="text-emerald-700">{statusMsg}</span>
      ) : null}
    </div>
  );
}
