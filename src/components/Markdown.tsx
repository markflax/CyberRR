import type { ReactNode } from "react";
import { parseMarkdown, type Inline } from "@/lib/markdown";

/**
 * Renders the Markdown subset of evidence notes as React elements. The text is parsed to a typed
 * tree and never inserted as HTML, so markup in a note is displayed as text. Links open in a new
 * tab with no referrer and no opener.
 */
function renderInline(nodes: Inline[]): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.t) {
      case "text":
        return n.v;
      case "strong":
        return <strong key={i}>{renderInline(n.c)}</strong>;
      case "em":
        return <em key={i}>{renderInline(n.c)}</em>;
      case "code":
        return <code key={i} className="rounded bg-surface-2 px-1 font-mono text-[12px]">{n.v}</code>;
      case "link":
        return (
          <a key={i} href={n.href} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline">
            {n.v}
          </a>
        );
    }
  });
}

export function Markdown({ source }: { source: string }) {
  const blocks = parseMarkdown(source);
  return (
    <div className="space-y-2">
      {blocks.map((b, i) => {
        switch (b.t) {
          case "p":
            return <p key={i}>{renderInline(b.c)}</p>;
          case "h":
            return b.level === 1 ? (
              <h4 key={i} className="text-base font-semibold">{renderInline(b.c)}</h4>
            ) : (
              <h5 key={i} className="font-semibold">{renderInline(b.c)}</h5>
            );
          case "ul":
            return <ul key={i} className="list-disc pl-5">{b.items.map((it, j) => <li key={j}>{renderInline(it)}</li>)}</ul>;
          case "ol":
            return <ol key={i} className="list-decimal pl-5">{b.items.map((it, j) => <li key={j}>{renderInline(it)}</li>)}</ol>;
          case "pre":
            return <pre key={i} className="overflow-x-auto rounded bg-surface-2 p-2 font-mono text-[12px]">{b.v}</pre>;
        }
      })}
    </div>
  );
}
