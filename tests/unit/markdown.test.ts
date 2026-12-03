import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown, safeHref } from "@/lib/markdown";

describe("safe links", () => {
  it("accepts http and https only", () => {
    expect(safeHref("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(safeHref("http://example.com")).toBe("http://example.com/");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x.example", "//evil.example", "mailto:a@b.c", "not a url", "https://user:pw@example.com"]) {
      expect(safeHref(bad), bad).toBeNull();
    }
  });
});

describe("inline markdown", () => {
  it("parses strong, emphasis, code and links", () => {
    expect(parseInline("a **b** *c* `d` [e](https://example.com)")).toEqual([
      { t: "text", v: "a " },
      { t: "strong", c: [{ t: "text", v: "b" }] },
      { t: "text", v: " " },
      { t: "em", c: [{ t: "text", v: "c" }] },
      { t: "text", v: " " },
      { t: "code", v: "d" },
      { t: "text", v: " " },
      { t: "link", href: "https://example.com/", v: "e" },
    ]);
  });
  it("leaves an unsafe link as plain text and never produces a link node for it", () => {
    const nodes = parseInline("[click](javascript:alert(1))");
    expect(nodes.some((n) => n.t === "link")).toBe(false);
    expect(nodes.map((n) => (n.t === "text" ? n.v : "")).join("")).toContain("javascript:alert(1)");
  });
  it("keeps markup as text, so it cannot become HTML", () => {
    expect(parseInline('<script>alert(1)</script><img src=x onerror=alert(1)>')).toEqual([{ t: "text", v: '<script>alert(1)</script><img src=x onerror=alert(1)>' }]);
  });
});

describe("block markdown", () => {
  it("parses headings, lists, paragraphs and fenced code", () => {
    const blocks = parseMarkdown("# Title\n\nSome text\nover two lines.\n\n- one\n- two\n\n1. first\n2. second\n\n```\ncode **not bold**\n```");
    expect(blocks).toEqual([
      { t: "h", level: 1, c: [{ t: "text", v: "Title" }] },
      { t: "p", c: [{ t: "text", v: "Some text over two lines." }] },
      { t: "ul", items: [[{ t: "text", v: "one" }], [{ t: "text", v: "two" }]] },
      { t: "ol", items: [[{ t: "text", v: "first" }], [{ t: "text", v: "second" }]] },
      { t: "pre", v: "code **not bold**" },
    ]);
  });
  it("does not interpret images or raw HTML blocks", () => {
    const blocks = parseMarkdown("![x](https://example.com/x.png)\n\n<div onclick=alert(1)>hi</div>");
    expect(JSON.stringify(blocks)).not.toContain('"t":"img"');
    expect(blocks.every((b) => b.t === "p")).toBe(true);
  });
  it("handles CRLF line endings", () => {
    expect(parseMarkdown("a\r\n\r\nb")).toHaveLength(2);
  });
});
