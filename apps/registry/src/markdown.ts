/**
 * Markdown rendering for untrusted content. Raw HTML is shown as text, images become
 * links so that a page never loads third-party content, and links are limited to
 * http(s), anchors, and paths that the caller resolves.
 */

import MarkdownIt from "markdown-it";
import { Html } from "./html.ts";

export interface RenderOptions {
  /** Maps a relative link to a URL. Undefined leaves the text without a link. */
  readonly resolve?: (target: string) => string | undefined;
  /** Rendered content comes from the repository rather than from a contributor. */
  readonly trusted?: boolean;
}

export interface Heading {
  readonly level: number;
  readonly id: string;
  readonly text: string;
}

const slug = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");

/** A destination that is safe to put in an href, or undefined. */
export function safeHref(target: string, options: RenderOptions): string | undefined {
  if (/^https?:\/\//i.test(target)) return URL.canParse(target) ? target : undefined;
  if (target.startsWith("#")) return `#h-${slug(decodeURIComponentSafe(target.slice(1)))}`;
  // "//host", "\\host", and any other scheme.
  if (/^(?:[a-z][a-z0-9+.-]*:|[/\\]{2})/i.test(target) || target.includes("\\")) return undefined;
  return options.resolve?.(target);
}

function decodeURIComponentSafe(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function renderMarkdown(source: string, options: RenderOptions = {}): { readonly html: Html; readonly headings: readonly Heading[] } {
  const md = new MarkdownIt({ html: false, linkify: false, typographer: false, maxNesting: 50 });
  const headings: Heading[] = [];
  const used = new Map<string, number>();
  const { rules } = md.renderer;
  const defaultLink = (tokens: Parameters<typeof md.renderer.renderToken>[0], index: number, opts: Parameters<typeof md.renderer.renderToken>[2]) => md.renderer.renderToken(tokens, index, opts);

  rules["heading_open"] = (tokens, index, opts) => {
    const token = tokens[index]!;
    const text = (tokens[index + 1]?.children ?? []).filter((child) => child.type === "text" || child.type === "code_inline").map((child) => child.content).join("");
    const base = slug(text) || "section";
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    // The prefix keeps author text from reusing ids that the page relies on.
    const id = `h-${count === 0 ? base : `${base}-${count}`}`;
    token.attrSet("id", id);
    headings.push({ level: Number(token.tag.slice(1)), id, text });
    return md.renderer.renderToken(tokens, index, opts);
  };
  const dropped: boolean[] = [];
  rules["link_open"] = (tokens, index, opts) => {
    const token = tokens[index]!;
    const href = safeHref(String(token.attrGet("href") ?? ""), options);
    dropped.push(href === undefined);
    if (href === undefined) return "<span>";
    token.attrSet("href", href);
    if (/^https?:/i.test(href)) token.attrSet("rel", options.trusted === true ? "noopener" : "noopener nofollow ugc");
    return defaultLink(tokens, index, opts);
  };
  rules["link_close"] = () => (dropped.pop() === true ? "</span>" : "</a>");
  rules["image"] = (tokens, index) => {
    const token = tokens[index]!;
    const href = safeHref(String(token.attrGet("src") ?? ""), options);
    const alt = md.utils.escapeHtml(token.content === "" ? "image" : token.content);
    return href === undefined ? `<span>[${alt}]</span>` : `<a href="${md.utils.escapeHtml(href)}" rel="noopener nofollow ugc">[${alt}]</a>`;
  };
  rules["table_open"] = () => '<div class="table" tabindex="0" role="region" aria-label="Table"><table>';
  rules["table_close"] = () => "</table></div>";
  return { html: new Html(md.render(source)), headings };
}

/** Remove a leading metadata block and the first heading, which the page already shows. */
export function bodyOf(markdown: string): string {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").replace(/^\s*#\s+[^\n]*\n/, "");
}
