/**
 * A deliberately small Markdown subset for evidence notes, parsed to a typed tree.
 *
 * The result is rendered as React elements, never as HTML, so markup in the text is shown as
 * text. Supported: headings (# to ###), paragraphs, bullet and numbered lists, fenced code,
 * **bold**, *italic*, `code` and [links](https://…). Links must be http or https and carry no
 * credentials; anything else stays plain text. Images, raw HTML and every other construct are
 * not interpreted.
 */

export type Inline =
  | { t: "text"; v: string }
  | { t: "strong"; c: Inline[] }
  | { t: "em"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "link"; href: string; v: string };

export type Block =
  | { t: "p"; c: Inline[] }
  | { t: "h"; level: 1 | 2 | 3; c: Inline[] }
  | { t: "ul"; items: Inline[][] }
  | { t: "ol"; items: Inline[][] }
  | { t: "pre"; v: string };

/** The link target when it is safe to follow, otherwise null. */
export function safeHref(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || !url.hostname) return null;
  return url.href;
}

const MAX_DEPTH = 3;

/** Regular-expression captures as plain strings (an unmatched group is empty), or null. */
function match(re: RegExp, text: string): string[] | null {
  const m = re.exec(text);
  return m ? m.map((x) => x ?? "") : null;
}

export function parseInline(source: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer) out.push({ t: "text", v: buffer });
    buffer = "";
  };
  let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);
    let m: string[] | null;
    if ((m = match(/^`([^`\n]+)`/, rest))) {
      flush();
      out.push({ t: "code", v: m[1] ?? "" });
      i += (m[0] ?? "").length;
    } else if ((m = match(/^\[([^\]\n]{1,200})\]\(([^)\s]{1,2000})\)/, rest))) {
      const href = safeHref(m[2] ?? "");
      if (href) {
        flush();
        out.push({ t: "link", href, v: m[1] ?? "" });
        i += (m[0] ?? "").length;
      } else {
        buffer += source.charAt(i);
        i += 1;
      }
    } else if (depth < MAX_DEPTH && (m = match(/^\*\*([^*\n]+?)\*\*/, rest))) {
      flush();
      out.push({ t: "strong", c: parseInline(m[1] ?? "", depth + 1) });
      i += (m[0] ?? "").length;
    } else if (depth < MAX_DEPTH && (m = match(/^\*([^*\s][^*\n]*?)\*/, rest))) {
      flush();
      out.push({ t: "em", c: parseInline(m[1] ?? "", depth + 1) });
      i += (m[0] ?? "").length;
    } else {
      buffer += source.charAt(i);
      i += 1;
    }
  }
  flush();
  return out;
}

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const endParagraph = () => {
    if (paragraph.length) blocks.push({ t: "p", c: parseInline(paragraph.join(" ")) });
    paragraph = [];
  };
  const endList = () => {
    if (list) blocks.push({ t: list.ordered ? "ol" : "ul", items: list.items.map((x) => parseInline(x)) });
    list = null;
  };

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n] ?? "";
    if (/^```/.test(line)) {
      endParagraph();
      endList();
      const code: string[] = [];
      n += 1;
      while (n < lines.length && !/^```/.test(lines[n] ?? "")) code.push(lines[n++] ?? "");
      blocks.push({ t: "pre", v: code.join("\n") });
      continue;
    }
    if (line.trim() === "") {
      endParagraph();
      endList();
      continue;
    }
    const heading = match(/^(#{1,3})\s+(.+)$/, line);
    if (heading) {
      endParagraph();
      endList();
      blocks.push({ t: "h", level: (heading[1] ?? "#").length as 1 | 2 | 3, c: parseInline((heading[2] ?? "").trim()) });
      continue;
    }
    const bullet = match(/^\s*[-*]\s+(.+)$/, line);
    const numbered = match(/^\s*\d{1,3}[.)]\s+(.+)$/, line);
    const item = bullet ?? numbered;
    if (item) {
      endParagraph();
      const ordered = !bullet;
      if (list && list.ordered !== ordered) endList();
      list ??= { ordered, items: [] };
      list.items.push((item[1] ?? "").trim());
      continue;
    }
    endList();
    paragraph.push(line.trim());
  }
  endParagraph();
  endList();
  return blocks;
}
