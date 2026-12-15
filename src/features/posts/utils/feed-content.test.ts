import { expect, it } from "vitest";
import { renderFeedContent } from "./feed-content";

const post = "https://example.org/post/song";

it("keeps structured content, absolute links and a way to open interactive scores", () => {
  const html = renderFeedContent(
    {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 3 },
          content: [{ type: "text", text: "练习" }],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "琴谱",
              marks: [
                { type: "bold" },
                { type: "link", attrs: { href: "/piano?score=1&v=2" } },
              ],
            },
            { type: "hardBreak" },
            { type: "text", text: "下一行" },
          ],
        },
        {
          type: "orderedList",
          attrs: { start: 3 },
          content: [
            { type: "listItem", content: [{ type: "text", text: "音阶" }] },
          ],
        },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableHeader",
                  attrs: { colspan: 2 },
                  content: [{ type: "text", text: "小节" }],
                },
              ],
            },
          ],
        },
        { type: "image", attrs: { src: "/images/a.png", alt: 'A"B' } },
        { type: "guitarPro", attrs: { fileName: "A&B.gp" } },
        {
          type: "video",
          attrs: {
            provider: "youtube",
            videoId: "dQw4w9WgXcQ",
            start: 30,
            title: "播放",
          },
        },
      ],
    },
    post,
  );
  expect(html).toContain(
    '<h3>练习</h3><p><a href="https://example.org/piano?score=1&amp;v=2"><strong>琴谱</strong></a><br>下一行</p>',
  );
  expect(html).toContain('<ol start="3"><li>音阶</li></ol>');
  expect(html).toContain('<table><tr><th colspan="2">小节</th></tr></table>');
  expect(html).toContain(
    '<img src="https://example.org/images/a.png" alt="A&quot;B">',
  );
  expect(html).toContain(
    `<a href="${post}">在原文打开互动吉他谱 · A&amp;B.gp</a>`,
  );
  expect(html).toContain(
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&amp;t=30s",
  );
});

it("preserves code and fallback text without trusting markup or executable URLs", () => {
  const html = renderFeedContent(
    {
      type: "doc",
      content: [
        {
          type: "codeBlock",
          attrs: { highlightedHtml: "<script>bad()</script>" },
          content: [{ type: "text", text: "x < 3 && y\n]]>" }],
        },
        {
          type: "unknown",
          content: [
            {
              type: "text",
              text: "<b>read</b>",
              marks: [
                { type: "link", attrs: { href: " javascript:alert(1)" } },
              ],
            },
          ],
        },
        { type: "image", attrs: { src: "data:text/html,hi", alt: "photo" } },
        { type: "image", attrs: { src: "https://user:pwd@example.org" } },
        { type: "image", attrs: { src: "https://[" } },
      ],
    },
    post,
  );
  expect(html).toBe(
    "<pre><code>x &lt; 3 &amp;&amp; y\n]]&gt;</code></pre>&lt;b&gt;read&lt;/b&gt;photo",
  );
});
