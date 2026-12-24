// Small helpers for reading and writing formatted text.
export const escape = text => foundry.utils.escapeHTML(String(text));

// Text without its formatting, with links such as "@UUID[...]{Poisoned}" as plain words
export const plainText = html => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1").replace(/\s+/g, " ").trim();

// Text from a book or a roll table isn't always in paragraphs
export const paragraphs = html => /<(p|div|ul|ol|table|blockquote|section|h[1-6])\b/i.test(html) ? html : html.trim() && `<p>${html}</p>`;

// Put a bold name at the start of the first paragraph: "<p><strong>Riot!</strong>: The many..."
export function withName(name, html) {
  const text = paragraphs(html);
  if (!name) return text;
  const bold = `<strong>${escape(name)}</strong>`;
  return /^\s*<p[^>]*>/i.test(text) ? text.replace(/^\s*<p[^>]*>/i, start => `${start}${bold}: `) : `<p>${bold}</p>${text}`;
}
