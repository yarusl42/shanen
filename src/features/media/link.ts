import { fetch } from 'expo/fetch';
import { Parser } from 'htmlparser2';

const MAX_PAGE = 512 * 1024;
const TIMEOUT = 20_000;

/** What a web page says about itself. */
export type Page = { title: string | null; image: string | null };

/** Reads the title and picture that a page has for previews. */
export function parsePage(html: string, address: string): Page {
  const found: Record<string, string> = {};
  let title = '';
  let inTitle = false;
  const parser = new Parser({
    onopentag(name, { property, name: metaName, content }) {
      const key = property ?? metaName;
      if (name === 'meta' && key && content) found[key.toLowerCase()] ??= content;
      if (name === 'title') inTitle = title === '';
    },
    ontext(text) {
      if (inTitle) title += text;
    },
    onclosetag(name) {
      if (name === 'title') inTitle = false;
    },
  });
  parser.end(html);
  let image: string | null = null;
  try {
    image = new URL(found['og:image'] ?? found['twitter:image'] ?? '', address).href;
    if (!found['og:image'] && !found['twitter:image']) image = null;
  } catch {
    // No picture then.
  }
  return {
    title: (found['og:title'] ?? title).replace(/\s+/g, ' ').trim() || null,
    image: image?.startsWith('https://') ? image : null,
  };
}

/** Links are often pasted without the beginning. Null when it cannot be a link. */
export function cleanLink(text: string): string | null {
  const link = text.trim();
  const full = /^[a-z][a-z\d+.-]*:/i.test(link) ? link : `https://${link}`;
  return /^https?:\/\/[^\s/?#]+\.[^\s/?#]+\S*$/i.test(full) ? full : null;
}

/** The page behind a link, or null when it is a file. Never loads a whole video. */
export async function readPage(address: string): Promise<Page | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  try {
    const response = await fetch(address, { signal: controller.signal });
    if (!/^text\/html|xhtml/i.test(response.headers.get('content-type') ?? '')) return null;
    if (!response.ok) return { title: null, image: null };
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let html = '';
    while (reader && html.length < MAX_PAGE) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
    }
    return parsePage(html, address);
  } finally {
    clearTimeout(timer);
    controller.abort(); // Stops what was not read.
  }
}
