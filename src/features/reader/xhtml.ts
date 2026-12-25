import { Parser } from 'htmlparser2';

import type { Direction, RawBlock, StyleRange } from './model';

export type XhtmlResult = {
  blocks: RawBlock[];
  /** Kinds of content that were left out, such as `video`. */
  omitted: Set<string>;
};

/** Neither these nor anything inside them is text of the book. */
const IGNORED = new Set([
  'script', 'style', 'head', 'title', 'template', 'noscript', 'link', 'meta', 'rp', 'rt',
]);
const OMITTED: Record<string, string> = {
  form: 'forms', input: 'forms', button: 'forms', select: 'forms', textarea: 'forms',
  video: 'video', audio: 'audio', iframe: 'embedded pages', object: 'embedded content',
  embed: 'embedded content', canvas: 'embedded content',
};
const BLOCKS = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'caption', 'center', 'dd', 'details', 'div',
  'dl', 'dt', 'figcaption', 'figure', 'footer', 'header', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr',
  'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'tfoot', 'thead',
  'tr', 'ul',
]);
const STYLES: Record<string, StyleRange['style']> = {
  b: 'bold', strong: 'bold', i: 'italic', em: 'italic', cite: 'italic',
};
const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';

const isDirection = (value: string | undefined): value is Direction =>
  value === 'rtl' || value === 'ltr';

/** Turns a chapter into blocks of plain text. Links keep their text and lose their target. */
export function parseXhtml(html: string, resolveImage: (href: string) => string | null): XhtmlResult {
  const blocks: RawBlock[] = [];
  const omitted = new Set<string>();
  /** The open elements, with what they mean for the text inside them. */
  const open: { name: string; direction?: Direction }[] = [];
  const lists: { ordered: boolean; count: number }[] = [];
  let ignored = 0;
  let superscript = 0;
  let quote = 0;
  let marker: string | undefined;
  let heading: number | undefined;
  let inItem = 0;
  let text = '';
  let styles: StyleRange[] = [];
  const openStyles: { name: string; style: StyleRange['style']; start: number }[] = [];

  function flush() {
    const trimmed = text.trimEnd();
    const ranges = [...styles, ...openStyles.map(({ style, start }) => ({ style, start, end: text.length }))]
      .map((range) => ({ ...range, end: Math.min(range.end, trimmed.length) }))
      .filter((range) => range.start < range.end);
    if (trimmed) {
      blocks.push({
        kind: heading ? 'heading' : inItem > 0 ? 'list-item' : quote > 0 ? 'quote' : 'paragraph',
        level: heading,
        marker: heading ? undefined : marker,
        text: trimmed,
        styles: ranges,
        direction: open.findLast(({ direction }) => direction !== undefined)?.direction,
      });
      marker = undefined;
    }
    text = '';
    styles = [];
    openStyles.forEach((style) => (style.start = 0));
  }

  function addImage(href: string | undefined, alt: string) {
    flush();
    const asset = href ? resolveImage(href) : null;
    if (asset) blocks.push({ kind: 'image', text: alt, asset });
    else {
      omitted.add('pictures');
      blocks.push({ kind: 'notice', text: alt ? `[Picture: ${alt}]` : '[Picture]' });
    }
  }

  const parser = new Parser(
    {
      onopentag(name, attributes) {
        const label = OMITTED[name];
        if (label && ignored === 0) {
          omitted.add(label);
          flush();
        }
        if (IGNORED.has(name) || label) ignored++;
        if (ignored > 0) return;

        if (name === 'br') {
          text = text.trimEnd() && `${text.trimEnd()}\n`;
          return;
        }
        if (name === 'img' || name === 'image') {
          addImage(attributes.src ?? attributes['xlink:href'] ?? attributes.href, (attributes.alt ?? '').trim());
          return;
        }
        if (BLOCKS.has(name)) flush();
        open.push({ name, direction: isDirection(attributes.dir) ? attributes.dir : undefined });
        if (/^h[1-6]$/.test(name)) heading = Number(name[1]);
        else if (name === 'blockquote') quote++;
        else if (name === 'ol' || name === 'ul') {
          lists.push({ ordered: name === 'ol', count: (Number(attributes.start) || 1) - 1 });
        } else if (name === 'li') {
          inItem++;
          const list = lists.at(-1);
          marker = list?.ordered ? `${++list.count}.` : '•';
        } else if (name === 'sup') superscript++;
        else if ((name === 'td' || name === 'th') && text.trim()) text = `${text.trimEnd()} · `;
        const style = STYLES[name];
        if (style) openStyles.push({ name, style, start: text.length });
      },

      ontext(data) {
        if (ignored > 0) return;
        let part = data.replace(/[ \t\r\n\f]+/g, ' ');
        // A note number would otherwise become a part of the word before it.
        if (superscript > 0) part = part.replace(/[0-9]/g, (digit) => SUPERSCRIPT[Number(digit)]);
        if (text === '' || /\s$/.test(text)) part = part.trimStart();
        text += part;
      },

      onclosetag(name) {
        if (IGNORED.has(name) || OMITTED[name]) {
          ignored = Math.max(0, ignored - 1);
          return;
        }
        if (ignored > 0 || name === 'br' || name === 'img' || name === 'image') return;
        if (!open.some((element) => element.name === name)) return;
        if (BLOCKS.has(name)) flush();
        while (open.pop()?.name !== name);
        if (/^h[1-6]$/.test(name)) heading = undefined;
        else if (name === 'blockquote') quote--;
        else if (name === 'ol' || name === 'ul') lists.pop();
        else if (name === 'li') {
          inItem--;
          marker = undefined;
        } else if (name === 'sup') superscript--;
        if (STYLES[name]) {
          const index = openStyles.findLastIndex((style) => style.name === name);
          const [style] = index < 0 ? [] : openStyles.splice(index, 1);
          if (style && style.start < text.length) {
            styles.push({ start: style.start, end: text.length, style: style.style });
          }
        }
      },
    },
    { recognizeSelfClosing: true, lowerCaseTags: true, decodeEntities: true }
  );
  parser.end(html);
  flush();
  return { blocks, omitted };
}
