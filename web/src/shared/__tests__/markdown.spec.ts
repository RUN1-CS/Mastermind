import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../markdown";

describe("renderMarkdown", () => {
  it("renders ordinary formatting, including Japanese", () => {
    const html = renderMarkdown("**重要**: ship it\n\n- one\n- two\n\n`code`");
    expect(html).toContain("<strong>重要</strong>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<code>code</code>");
  });
  it("removes scripts, event handlers and dangerous elements", () => {
    const html = renderMarkdown(
      '<script>alert(1)</script><img src=x onerror="alert(2)"><iframe src="https://evil.example"></iframe><form action="x"><input></form>ok',
    );
    expect(html).not.toMatch(/script|onerror|iframe|<form|<input|<img/i);
    expect(html).toContain("ok");
  });
  it("refuses javascript: and data: links", () => {
    expect(renderMarkdown("[x](javascript:alert(1))")).not.toContain(
      "javascript:",
    );
    expect(
      renderMarkdown('<a href="data:text/html;base64,AAAA">x</a>'),
    ).not.toContain("data:");
  });
  it("opens links safely in a new tab", () => {
    const html = renderMarkdown("[docs](https://example.com/page)");
    expect(html).toContain('target="_blank"');
    expect(html).toMatch(/rel="noopener noreferrer nofollow"/);
  });
  it("does not let inline styles through", () => {
    expect(
      renderMarkdown('<p style="position:fixed;inset:0">overlay</p>'),
    ).not.toContain("style");
  });
});
