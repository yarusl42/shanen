import type { Direction, RawBlock } from '../model';
import { countLetters } from '../tokens';

import type { PageContent } from './native';

/**
 * Turns the characters of a PDF page into paragraphs. A PDF only says where each character is, so
 * lines, spaces, columns, reading direction and paragraphs are worked out from the positions.
 */

/** One character. `y` grows downwards, unlike in the file. All values are in points. */
type Glyph = {
  char: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Place in the file, and whether there is a space before it there. */
  order: number;
  spaced: boolean;
};

/** Characters next to each other in one line, from left to right. */
type Fragment = { glyphs: Glyph[]; left: number; right: number; top: number; bottom: number };

type Line = Fragment & { text: string; em: number };

export type PageLayout = {
  blocks: RawBlock[];
  /** `text`: usable. `missing`: something is on the page, but no usable text. */
  status: 'text' | 'blank' | 'missing';
  /** Text was in columns or a table, so its order is less certain. */
  complex: boolean;
  /** A large part of the page is a picture, which may contain text. */
  hasPicture: boolean;
  /** Text turned sideways, which was left out. */
  sideways: boolean;
  /** Candidates for a repeated header or footer, by their place in `blocks`. */
  margins: { index: number; place: 'top' | 'bottom' }[];
};

const MARK = /[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7\u0300-\u036F]/;
const RTL = /[\u0590-\u05FF\uFB1D-\uFB4F]/;
const LTR = /[A-Za-z\u00AA\u00B5\u00BA\u00C0-\u02B8\u0370-\u052F]/;
const DIGIT = /[0-9]/;
const MIRRORED: Record<string, string> = {
  '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«',
};
const OPENING = '([{«';
const CLOSING = ')]}»';
const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';

const median = (values: number[]) =>
  values.length === 0 ? 0 : [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

function toGlyphs({ text, boxes, width, height, rotation }: PageContent): Glyph[] {
  const glyphs: Glyph[] = [];
  let spaced = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (/[\s\u0000-\u001F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/.test(char)) {
      spaced = true;
      continue;
    }
    const [x1, y1, x2, y2] = [0, 1, 2, 3].map((offset) => boxes[index * 4 + offset] / 10);
    const [a, b, c, d] =
      rotation === 1
        ? [y1, x1, y2, x2]
        : rotation === 2
          ? [width - x2, y1, width - x1, y2]
          : rotation === 3
            ? [width - y2, height - x2, width - y1, height - x1]
            : [x1, height - y2, x2, height - y1];
    const [left, right] = a < c ? [a, c] : [c, a];
    const [top, bottom] = b < d ? [b, d] : [d, b];
    // Outside the visible page.
    if (right < 0 || bottom < 0 || left > width || top > height) continue;
    for (const part of char.normalize('NFKD').length > 1 && /[\uFB1D-\uFB4F]/.test(char)
      ? char.normalize('NFKD')
      : /[\uFB00-\uFB06]/.test(char)
        ? char.normalize('NFKC')
        : char) {
      glyphs.push({ char: part, left, right, top, bottom, order: glyphs.length, spaced });
      spaced = false;
    }
  }
  return glyphs;
}

/**
 * The height of a Hebrew or a small Latin letter, which says more than the declared font size.
 * Other characters are converted, so that a line of capitals does not look larger.
 */
function letterHeight(glyphs: Glyph[]): number {
  const heights = glyphs
    .map(({ char, top, bottom }) => {
      if (/[\u05D0-\u05EAacemnorsuvwxz]/.test(char)) return /[יל]/.test(char) ? 0 : bottom - top;
      return /[A-Z0-9bdhklgpqy]/.test(char) ? (bottom - top) * 0.72 : 0;
    })
    .filter((height) => height > 1);
  return median(heights) || 7;
}

/** Puts characters on lines by their vertical position, whatever their order in the file. */
function toRows(glyphs: Glyph[], height: number): Glyph[][] {
  const rows: { glyphs: Glyph[]; top: number; bottom: number }[] = [];
  // Digits and signs may be raised, so they do not start a line of their own.
  const isTall = ({ char, top, bottom }: Glyph) =>
    (RTL.test(char) || LTR.test(char)) && !MARK.test(char) && bottom - top >= height * 0.75;
  const tall = glyphs.filter(isTall).sort((a, b) => a.top + a.bottom - b.top - b.bottom);
  for (const glyph of tall) {
    const middle = (glyph.top + glyph.bottom) / 2;
    const row = rows.findLast(({ top, bottom }) => middle > top && middle < bottom);
    if (row) row.glyphs.push(glyph);
    else {
      // Only the first character sets the extent, so that a slope cannot swallow the next line.
      rows.push({ glyphs: [glyph], top: glyph.top, bottom: glyph.bottom });
    }
  }
  for (const glyph of glyphs) {
    if (isTall(glyph)) continue;
    const middle = (glyph.top + glyph.bottom) / 2;
    let best: (typeof rows)[number] | undefined;
    let least = height;
    for (const row of rows) {
      const near = row.glyphs.some(
        (other) => other.right > glyph.left - height * 3 && other.left < glyph.right + height * 3
      );
      const distance = Math.max(row.top - middle, 0, middle - row.bottom);
      if (near && distance < least) {
        least = distance;
        best = row;
      }
    }
    if (best) best.glyphs.push(glyph);
    else rows.push({ glyphs: [glyph], top: glyph.top, bottom: glyph.bottom });
  }
  return rows.map((row) => row.glyphs);
}

function toFragment(glyphs: Glyph[]): Fragment {
  return {
    glyphs,
    left: Math.min(...glyphs.map(({ left }) => left)),
    right: Math.max(...glyphs.map(({ right }) => right)),
    top: Math.min(...glyphs.map(({ top }) => top)),
    bottom: Math.max(...glyphs.map(({ bottom }) => bottom)),
  };
}

/** Cuts a row at wide gaps, which may separate columns. */
function toFragments(row: Glyph[], gap: number): Fragment[] {
  const sorted = [...row].sort((a, b) => a.left - b.left);
  const fragments: Glyph[][] = [];
  let right = -Infinity;
  for (const glyph of sorted) {
    if (glyph.left - right > gap) fragments.push([]);
    fragments[fragments.length - 1].push(glyph);
    right = Math.max(right, glyph.right);
  }
  return fragments.map(toFragment);
}

type Gap = { left: number; right: number };

/** The parts of the gaps that are also free of these fragments. */
function narrow(gaps: Gap[], fragments: Fragment[], minimum: number): Gap[] {
  let result = gaps;
  for (const { left, right } of fragments) {
    result = result.flatMap((gap) => {
      if (right <= gap.left || left >= gap.right) return [gap];
      return [
        { left: gap.left, right: left },
        { left: right, right: gap.right },
      ].filter((rest) => rest.right - rest.left >= minimum);
    });
  }
  return result;
}

/**
 * Finds stretches of the page where the same vertical strip stays empty: columns. The pieces are
 * returned in reading order, each a list of fragments that belong together.
 */
function toRegions(
  fragments: Fragment[],
  height: number,
  rtl: boolean
): { fragments: Fragment[]; column: boolean }[] {
  const minimum = height * 1.7;
  // Rows of the whole page: fragments of different columns need not be level with each other.
  const bands: Fragment[][] = [];
  let bottom = -Infinity;
  for (const fragment of [...fragments].sort((a, b) => a.top + a.bottom - b.top - b.bottom)) {
    const middle = (fragment.top + fragment.bottom) / 2;
    if (bands.length === 0 || middle > bottom) {
      bands.push([]);
      bottom = fragment.bottom;
    }
    bands[bands.length - 1].push(fragment);
  }

  const regions: { fragments: Fragment[]; column: boolean }[] = [];
  let plain: Fragment[] = [];
  const endPlain = () => {
    if (plain.length > 0) regions.push({ fragments: plain, column: false });
    plain = [];
  };
  const page = { left: -Infinity, right: Infinity };
  for (let start = 0; start < bands.length; ) {
    let gaps = narrow([page], bands[start], minimum);
    let best: { end: number; gaps: Gap[] } | null = null;
    for (let end = start + 1; end <= bands.length; end++) {
      const rows = bands.slice(start, end).flat();
      const useful = gaps.filter(
        (gap) =>
          Number.isFinite(gap.left) &&
          Number.isFinite(gap.right) &&
          // Each side needs enough lines to be a column and not a list of numbers or a signature.
          rows.filter(({ right }) => right <= gap.left).length >= 3 &&
          rows.filter(({ left }) => left >= gap.right).length >= 3
      );
      if (useful.length > 0) best = { end, gaps: useful };
      if (end === bands.length) break;
      gaps = narrow(gaps, bands[end], minimum);
      if (!gaps.some(({ left, right }) => Number.isFinite(left) && Number.isFinite(right))) break;
    }
    // A strip that begins later must not pull in a heading above the columns.
    if (!best || narrow(best.gaps, [], 0).length === 0 || bands[start].length === 1 && !touchesOneSide(bands[start][0], best.gaps)) {
      plain.push(...bands[start]);
      start++;
      continue;
    }
    endPlain();
    const rows = bands.slice(start, best.end).flat();
    const strips = [...best.gaps].sort((a, b) => a.left - b.left);
    const columns = [...strips, null].map((strip, index) =>
      rows.filter(
        ({ left, right }) =>
          (index === 0 || left >= strips[index - 1].right) && (strip === null || right <= strip.left)
      )
    );
    for (const column of rtl ? columns.reverse() : columns) {
      if (column.length > 0) regions.push({ fragments: column, column: true });
    }
    start = best.end;
  }
  endPlain();
  return regions;
}

const touchesOneSide = ({ left, right }: Fragment, gaps: Gap[]) =>
  gaps.every((gap) => right <= gap.left || left >= gap.right);

/** Vowel points go to the letter they are drawn at. */
function attachMarks(glyphs: Glyph[]): (Glyph & { marks: string })[] {
  const letters = glyphs
    .filter(({ char }) => !MARK.test(char))
    .map((glyph) => ({ ...glyph, marks: '' }));
  const marks = glyphs.filter(({ char }) => MARK.test(char)).sort((a, b) => b.right - a.right);
  for (const mark of marks) {
    // A letter drawn together with its points: PDFium cuts its box into equal slices, from right
    // to left. All of them together are the letter.
    const whole = letters.find(
      (letter) =>
        RTL.test(letter.char) &&
        Math.abs(letter.left - mark.right) < 0.25 &&
        Math.abs(letter.top - mark.top) < 0.25 &&
        Math.abs(letter.bottom - mark.bottom) < 0.25
    );
    if (whole) {
      whole.marks += mark.char;
      whole.left = mark.left;
      continue;
    }
    const center = (mark.left + mark.right) / 2;
    let best: (typeof letters)[number] | undefined;
    let least = Infinity;
    for (const letter of letters) {
      if (!RTL.test(letter.char) && !LTR.test(letter.char)) continue;
      const distance =
        Math.max(letter.left - center, 0, center - letter.right) * 100 +
        Math.abs((letter.left + letter.right) / 2 - center);
      if (distance < least) {
        least = distance;
        best = letter;
      }
    }
    if (best && !best.marks.includes(mark.char)) best.marks += mark.char;
  }
  return letters.sort((a, b) => a.left + a.right - b.left - b.right);
}

type Cell = { text: string; kind: 'R' | 'L' | 'N' | 'O' | ' '; closing?: boolean };

/** Reads one line in its logical order. */
function readLine(fragments: Fragment[], rtl: boolean, mirror: boolean): Line {
  const all = toFragment(fragments.flatMap(({ glyphs }) => glyphs));
  const height = letterHeight(all.glyphs);
  const letters = attachMarks(all.glyphs);
  const middle = median(letters.filter(({ top, bottom }) => bottom - top > height * 0.7).map(({ top, bottom }) => (top + bottom) / 2));

  // Letter spacing makes every gap wider, so a space is judged against the usual gap of the line.
  const gaps = letters.slice(1).map((glyph, index) => glyph.left - letters[index].right);
  const usual = Math.max(0, Math.min(median(gaps), height * 0.8));
  const cells: Cell[] = [];
  letters.forEach((glyph, index) => {
    if (index > 0) {
      const previous = letters[index - 1];
      // PDFium reports some letters with a dagesh as a dot, with false gaps on both sides.
      const tiny = [glyph, previous].some(({ char, top, bottom }) => RTL.test(char) && bottom - top < height * 0.3);
      const [first, second] = glyph.order < previous.order ? [glyph, previous] : [previous, glyph];
      // A space in the file only counts where there is a gap: PDFium also makes up its own.
      const spaced = second.spaced && second.order - first.order <= 1 + first.marks.length;
      if (gaps[index - 1] > usual + height * (tiny ? 0.45 : spaced ? 0.1 : 0.3)) cells.push({ text: ' ', kind: ' ' });
    }
    const { char, marks } = glyph;
    const small = glyph.bottom - glyph.top < height * 1.25 && (glyph.top + glyph.bottom) / 2 < middle - height * 0.2;
    if (DIGIT.test(char) && small) cells.push({ text: SUPERSCRIPT[Number(char)], kind: 'O' });
    else {
      const kind = RTL.test(char) ? 'R' : LTR.test(char) ? 'L' : DIGIT.test(char) ? 'N' : 'O';
      cells.push({ text: (char + marks).normalize('NFC'), kind });
    }
  });

  const text = rtl ? readRtl(cells, mirror) : readLtr(cells, mirror);
  return { ...all, text: text.replace(/ +/g, ' ').trim(), em: height };
}

/** Finds where a run of the other direction that starts at `start` ends. */
function runEnd(cells: Cell[], start: number, step: 1 | -1, belongs: (cell: Cell) => boolean, joins: (between: Cell[]) => boolean): number {
  let end = start;
  for (let index = start + step; index >= 0 && index < cells.length; index += step) {
    if (belongs(cells[index])) {
      const between = step > 0 ? cells.slice(end + 1, index) : cells.slice(index + 1, end);
      if (between.length > 0 && !joins(between)) break;
      end = index;
    } else if (cells[index].kind !== 'O' && cells[index].kind !== ' ') break;
  }
  return end;
}

const isPlain = (cells: Cell[]) => cells.length === 1 && /^[.,:/+\-]$/.test(cells[0].text);

function readRtl(cells: Cell[], mirror: boolean): string {
  let text = '';
  for (let index = cells.length - 1; index >= 0; index--) {
    const cell = cells[index];
    if (cell.kind === 'L' || cell.kind === 'N') {
      const hasLatin = (from: number, to: number) => cells.slice(from, to + 1).some(({ kind }) => kind === 'L');
      const digits = runEnd(cells, index, -1, ({ kind }) => kind === 'N', isPlain);
      // Latin words keep their order among each other, digits only within a number.
      let end = runEnd(cells, index, -1, ({ kind }) => kind === 'L' || kind === 'N', () => true);
      if (!hasLatin(end, index)) end = cell.kind === 'N' ? digits : index;
      // Signs such as % and $ belong to the number they touch.
      while (end > 0 && /^[$₪€£#+\-]$/.test(cells[end - 1].text) && (end === 1 || cells[end - 2].kind === ' ')) end--;
      const sign = /^[%‰]$/.test(text.at(-1) ?? '') && cell.kind === 'N';
      if (sign) text = text.slice(0, -1);
      text += cells.slice(end, index + 1).map((part) => part.text).join('') + (sign ? '%' : '');
      index = end;
    } else {
      text += mirror ? (MIRRORED[cell.text] ?? cell.text) : cell.text;
    }
  }
  return text;
}

function readLtr(cells: Cell[], mirror: boolean): string {
  let text = '';
  for (let index = 0; index < cells.length; index++) {
    if (cells[index].kind !== 'R') {
      text += cells[index].text;
      continue;
    }
    const end = runEnd(cells, index, 1, ({ kind }) => kind === 'R' || kind === 'N', () => true);
    // A number at the end of the run belongs to the English text around it.
    let last = end;
    while (cells[last].kind !== 'R') last--;
    text += readRtl(cells.slice(index, last + 1), mirror);
    index = last;
  }
  return text;
}

/** Whether the file stores brackets in Hebrew as they look instead of what they mean. */
function bracketsLookMirrored(rows: Fragment[][]): boolean {
  let votes = 0;
  for (const row of rows) {
    const line = readLine(row, true, false).text;
    if (!RTL.test(line)) continue;
    const first = [...line].find((char) => OPENING.includes(char) || CLOSING.includes(char));
    const last = [...line].findLast((char) => OPENING.includes(char) || CLOSING.includes(char));
    if (!first || !last) continue;
    if (CLOSING.includes(first) && OPENING.includes(last)) votes++;
    if (OPENING.includes(first) && CLOSING.includes(last)) votes--;
  }
  return votes >= 0;
}

const ENDS_SENTENCE = /[.!?:…]["”״'’)\]⁰¹²³⁴⁵⁶⁷⁸⁹]*$/;

/** Joins the lines of a paragraph. English words divided at the end of a line are put together. */
function joinLines(lines: string[]): string {
  return lines.reduce((text, line) => {
    if (/[a-z]-$/.test(text) && /^[a-z]/.test(line)) return text.slice(0, -1) + line;
    if (/[\u05BE/–—-]$/.test(text) && !/\s.$/.test(text)) return text + line;
    return `${text} ${line}`;
  });
}

function toParagraphs(lines: Line[], rtl: boolean, body: number): (RawBlock & { lines: Line[] })[] {
  const left = Math.min(...lines.map((line) => line.left));
  const right = Math.max(...lines.map((line) => line.right));
  const width = right - left;
  const pitches = lines.slice(1).map((line, index) => line.bottom - lines[index].bottom);
  // In a short text the gaps between paragraphs would pass for the usual distance.
  const pitch = Math.min(median(pitches.filter((value) => value > 0)) || Infinity, body * 4);
  /** How far a line stays away from the side where reading starts, and from the other one. */
  const indent = (line: Line) => (rtl ? right - line.right : line.left - left);
  const rest = (line: Line) => (rtl ? line.left - left : right - line.right);

  const groups: Line[][] = [];
  lines.forEach((line, index) => {
    const previous = lines[index - 1];
    const starts =
      !previous ||
      line.bottom - previous.bottom > Math.max(pitch * 1.35, line.em * 2.2) ||
      Math.abs(line.em - previous.em) > previous.em * 0.18 ||
      (indent(line) > line.em * 1.2 && indent(previous) < line.em * 0.6 && indent(line) < width * 0.3) ||
      (rest(previous) > width * 0.12 && ENDS_SENTENCE.test(previous.text)) ||
      rest(previous) > width * 0.4 ||
      /^(?:[•●▪◦·]|\d{1,3}[.)]|[א-ת][.)])\s/.test(line.text);
    if (starts) groups.push([line]);
    else groups[groups.length - 1].push(line);
  });

  return groups.map((group) => {
    const em = median(group.map((line) => line.em));
    const text = joinLines(group.map((line) => line.text));
    const heading = em > body * 1.18 && group.length <= 3 && text.length < 200;
    return {
      kind: heading ? 'heading' : 'paragraph',
      level: heading ? (em > body * 1.6 ? 1 : 2) : undefined,
      text,
      direction: rtl ? 'rtl' : 'ltr',
      lines: group,
    };
  });
}

/** How much of the page is dark away from its characters, 0 to 1. */
function measureInk({ ink, width, height }: PageContent, glyphs: Glyph[]) {
  const rows = ink.map((row) => [...row]);
  const count = () => rows.reduce((sum, row) => sum + row.filter((cell) => cell === '#').length, 0);
  const columns = rows[0]?.length ?? 0;
  const total = Math.max(1, columns * rows.length);
  const all = count() / total;
  for (const { left, right, top, bottom } of glyphs) {
    const to = (value: number, size: number, cells: number) => Math.floor((value / size) * cells);
    for (let y = Math.max(0, to(top, height, rows.length) - 1); y <= Math.min(rows.length - 1, to(bottom, height, rows.length) + 1); y++) {
      for (let x = Math.max(0, to(left, width, columns) - 1); x <= Math.min(columns - 1, to(right, width, columns) + 1); x++) {
        rows[y][x] = ' ';
      }
    }
  }
  return { all, outside: count() / total };
}

/** Whether these characters mean something. Some files map their letters to nonsense. */
function isUsable(glyphs: Glyph[]): boolean {
  const text = glyphs.map(({ char }) => char).join('');
  const { hebrew, latin } = countLetters(text);
  const broken = text.match(/[\u0000-\u001F\u007F-\u009F\uE000-\uF8FF\uFFFD]/g)?.length ?? 0;
  return hebrew + latin >= 3 && broken < text.length * 0.1 && hebrew + latin > text.length * 0.25;
}

export function layoutPage(content: PageContent): PageLayout {
  const everything = toGlyphs(content);
  const ink = measureInk(content, everything);
  const empty = { blocks: [], complex: false, hasPicture: false, sideways: false, margins: [] };
  if (!isUsable(everything)) {
    const blank = ink.all < 0.0003 && everything.length === 0;
    return { ...empty, status: blank ? 'blank' : 'missing' };
  }

  const height = letterHeight(everything);
  // Letters drawn many times over each other to look bold would be read twice.
  const seen = new Set<string>();
  const glyphs = everything.filter(({ char, left, top }) => {
    const step = height * 0.15;
    const key = `${char}${Math.round(left / step)}/${Math.round(top / step)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const { hebrew, latin } = countLetters(glyphs.map(({ char }) => char).join(''));
  const pageRtl = hebrew >= latin;
  const fragments = toRows(glyphs, height).flatMap((row) => toFragments(row, height * 1.7));
  const regions = toRegions(fragments, height, pageRtl);
  const mirror = bracketsLookMirrored(regions.flatMap((region) => toLines(region.fragments)));

  const blocks: (RawBlock & { lines: Line[] })[] = [];
  let letters = 0;
  let alone = 0;
  for (const region of regions) {
    const rows = toLines(region.fragments);
    const count = countLetters(rows.flat().flatMap((row) => row.glyphs.map(({ char }) => char)).join(''));
    const rtl: Direction = count.hebrew === count.latin ? (pageRtl ? 'rtl' : 'ltr') : count.hebrew > count.latin ? 'rtl' : 'ltr';
    const lines = rows.map((row) => {
      const own = countLetters(row.flatMap((part) => part.glyphs.map(({ char }) => char)).join(''));
      // A line entirely in the other language, such as an English title in a Hebrew text.
      const lineRtl = rtl === 'rtl' ? own.hebrew > 0 || own.latin === 0 : own.hebrew > 0 && own.latin === 0;
      return readLine(row, lineRtl, mirror);
    }).filter((line) => line.text !== '');
    letters += lines.reduce((sum, line) => sum + [...line.text].length, 0);
    alone += lines.filter((line) => [...line.text].length <= 1).length;
    if (lines.length === 0) continue;
    const paragraphs = toParagraphs(lines, rtl === 'rtl', height);
    const last = blocks.at(-1);
    const [first] = paragraphs;
    // A paragraph that goes on in the next column.
    if (
      region.column &&
      last?.kind === 'paragraph' &&
      first.kind === 'paragraph' &&
      last.direction === first.direction &&
      !ENDS_SENTENCE.test(last.text) &&
      last.text.length > 20
    ) {
      last.text = joinLines([last.text, first.text]);
      last.lines.push(...first.lines);
      paragraphs.shift();
    }
    blocks.push(...paragraphs);
  }

  // Sideways text comes out as many lines of one character each.
  const sideways = alone >= 5 && alone > letters * 0.05;
  const kept = sideways ? blocks.filter(({ text }) => [...text.replace(/\s/g, '')].length > 1 && !/^(\S )+\S$/.test(text)) : blocks;
  const margins = kept.flatMap(({ lines }, index): PageLayout['margins'] => {
    if (lines.length > 1) return [];
    if (lines[0].bottom < content.height * 0.12) return [{ index, place: 'top' }];
    return lines[0].top > content.height * 0.88 ? [{ index, place: 'bottom' }] : [];
  });
  return {
    blocks: kept.map(({ lines: _, ...block }) => block),
    status: 'text',
    complex: regions.some(({ column }) => column),
    hasPicture: ink.outside > 0.03,
    sideways,
    margins,
  };
}

/** The fragments of one region as lines from top to bottom. */
function toLines(fragments: Fragment[]): Fragment[][] {
  const lines: { parts: Fragment[]; top: number; bottom: number }[] = [];
  for (const fragment of [...fragments].sort((a, b) => a.top + a.bottom - b.top - b.bottom)) {
    const middle = (fragment.top + fragment.bottom) / 2;
    const line = lines.findLast(({ top, bottom }) => middle > top && middle < bottom);
    if (line) line.parts.push(fragment);
    else lines.push({ parts: [fragment], top: fragment.top, bottom: fragment.bottom });
  }
  return lines.map(({ parts }) => parts);
}
