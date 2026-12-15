import type { JSONContent } from "@tiptap/react";
import { clampHeadingLevel } from "./toc";
import { videoMetaOf, videoPageUrl, videoSourceOf } from "./video-source";

function escapeHtml(value: unknown) {
  if (typeof value !== "string") return "";
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function absoluteUrl(value: unknown, base: string, allowMail = false) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value, base);
    if (url.username || url.password) return "";
    if (
      url.protocol === "https:" ||
      url.protocol === "http:" ||
      (allowMail && url.protocol === "mailto:")
    )
      return escapeHtml(url.href);
  } catch {
    // Leave the label of a malformed link readable.
  }
  return "";
}

function renderText(node: JSONContent, postUrl: string) {
  let html = escapeHtml(node.text);
  for (const mark of node.marks ?? []) {
    switch (mark.type) {
      case "bold":
        html = `<strong>${html}</strong>`;
        break;
      case "italic":
        html = `<em>${html}</em>`;
        break;
      case "underline":
        html = `<u>${html}</u>`;
        break;
      case "strike":
        html = `<s>${html}</s>`;
        break;
      case "code":
        html = `<code>${html}</code>`;
        break;
      case "link": {
        const href = absoluteUrl(mark.attrs?.href, postUrl, true);
        if (href) html = `<a href="${href}">${html}</a>`;
        break;
      }
    }
  }
  return html;
}

// Feed readers cannot run the interactive renderer. Keep markup deliberately
// small and never pass through editor HTML, styles or syntax highlighting.
export function renderFeedContent(
  doc: JSONContent | null | undefined,
  postUrl: string,
) {
  function render(node: JSONContent): string {
    const attrs = node.attrs;
    const children = () => node.content?.map(render).join("") ?? "";
    switch (node.type) {
      case "text":
        return renderText(node, postUrl);
      case "paragraph":
        return `<p>${children()}</p>`;
      case "heading": {
        const level = clampHeadingLevel(attrs?.level);
        return `<h${level}>${children()}</h${level}>`;
      }
      case "hardBreak":
        return "<br>";
      case "horizontalRule":
        return "<hr>";
      case "blockquote":
        return `<blockquote>${children()}</blockquote>`;
      case "bulletList":
        return `<ul>${children()}</ul>`;
      case "orderedList": {
        const start = attrs?.start;
        return `<ol${Number.isSafeInteger(start) && start !== 1 ? ` start="${start}"` : ""}>${children()}</ol>`;
      }
      case "listItem":
        return `<li>${children()}</li>`;
      case "table":
        return `<table>${children()}</table>`;
      case "tableRow":
        return `<tr>${children()}</tr>`;
      case "tableHeader":
      case "tableCell": {
        const tag = node.type === "tableHeader" ? "th" : "td";
        const spans = ["rowspan", "colspan"]
          .map((name) => {
            const n = attrs?.[name];
            return Number.isSafeInteger(n) && n > 1 ? ` ${name}="${n}"` : "";
          })
          .join("");
        return `<${tag}${spans}>${children()}</${tag}>`;
      }
      case "inlineMath":
        return `<code>${escapeHtml(attrs?.latex)}</code>`;
      case "blockMath":
        return `<pre>${escapeHtml(attrs?.latex)}</pre>`;
      case "codeBlock": {
        const code =
          node.content?.map((part) => escapeHtml(part.text)).join("") ?? "";
        return `<pre><code>${code}</code></pre>`;
      }
      case "image": {
        const src = absoluteUrl(attrs?.src, postUrl);
        const alt = attrs?.alt === "null" ? "" : escapeHtml(attrs?.alt);
        return src ? `<img src="${src}" alt="${alt}">` : alt;
      }
      case "guitarPro": {
        const label = escapeHtml(attrs?.fileName);
        return `<p><a href="${escapeHtml(postUrl)}">在原文打开互动吉他谱${label ? " · " + label : ""}</a></p>`;
      }
      case "video": {
        const source = videoSourceOf(attrs);
        if (!source) return children();
        const title = videoMetaOf(attrs).title ?? "观看视频";
        return `<p><a href="${escapeHtml(videoPageUrl(source))}">${escapeHtml(title)}</a></p>`;
      }
      default:
        return children();
    }
  }
  return doc ? render(doc) : "";
}
