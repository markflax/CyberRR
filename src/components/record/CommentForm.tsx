"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addRecordCommentAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import type { RecordRef } from "@/server/platform/records/types";

interface Failure {
  message: string;
  issues?: { message: string }[];
}

const describe = (f: Failure) => [f.message, ...(f.issues ?? []).map((i) => i.message)].join(" ");

/** Adds a comment to any registered record. Comments cannot be edited or removed. */
export function CommentForm({ record }: { record: RecordRef }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-2 p-3"
      aria-label="Add a comment"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await addRecordCommentAction(record, { body });
          if (!result.ok) return setError(describe(result));
          setBody("");
          router.refresh();
        });
      }}
    >
      <label className="label" htmlFor="record-comment">Comment</label>
      <textarea id="record-comment" rows={3} className="input" value={body} onChange={(e) => setBody(e.target.value)} />
      <p className="hint">Comments are part of the record. They cannot be edited or removed; to correct one, add another.</p>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Posting…" : "Post comment"}</button>
    </form>
  );
}
