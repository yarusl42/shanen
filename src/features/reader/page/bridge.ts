import type { PageBlock, Place } from '../render';

export type PageColors = Record<
  'text' | 'background' | 'secondary' | 'accent' | 'highlight' | 'panel' | 'saved',
  string
>;

export type ToolbarAction = 'copy' | 'save' | 'niqqud' | 'translate';

/** From the app to the page. */
export type ToPage =
  | {
      type: 'open';
      /** How many chunks there are. The page asks for each when it needs it. */
      chunks: number;
      anchor: { chunk: number; block: string; word: number } | null;
      /** The pages go on to the left. */
      rtl: boolean;
      size: number;
      colors: PageColors;
    }
  | { type: 'chunk'; index: number; blocks: PageBlock[] }
  /** Replaces blocks that are on the page. */
  | { type: 'blocks'; blocks: PageBlock[] }
  | { type: 'toolbar'; id: number; saved: boolean; niqqud: boolean; canNiqqud: boolean; busy: boolean }
  | { type: 'size'; size: number }
  | { type: 'colors'; colors: PageColors }
  | { type: 'overlay'; open: boolean }
  /** The words of these blocks that are in the dictionary, by their number. */
  | { type: 'saved'; words: Record<string, number[]> }
  | { type: 'turn'; forward: boolean }
  /** Starts at 1. */
  | { type: 'goto'; page: number }
  | { type: 'deselect' };

/** From the page to the app. `id` numbers the selections, so that late answers can be ignored. */
export type FromPage =
  | { type: 'ready' }
  | { type: 'need'; index: number }
  /** The first word of the page the user turned to. */
  | { type: 'position'; block: string; word: number; end: boolean }
  /** Both are 0 while they are not known. */
  | { type: 'pages'; page: number; pages: number }
  | { type: 'select'; id: number; start: Place; end: Place }
  | { type: 'deselect' }
  | { type: 'action'; name: ToolbarAction; id: number }
  | { type: 'dismiss' };

const ACTIONS: unknown[] = ['copy', 'save', 'niqqud', 'translate'] satisfies ToolbarAction[];
const MAX_MESSAGE = 2000;

const isIndex = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isBlockId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9]{1,40}$/.test(value);

function toPlace(value: unknown): Place | null {
  if (typeof value !== 'object' || value === null) return null;
  const { block, word } = value as Record<string, unknown>;
  return isBlockId(block) && isIndex(word) ? { block, word } : null;
}

/** Accepts only the messages above. Anything else is null. */
export function parseMessage(data: string): FromPage | null {
  if (data.length > MAX_MESSAGE) return null;
  let message: Record<string, unknown>;
  try {
    message = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof message !== 'object' || message === null) return null;
  const { type } = message;
  switch (type) {
    case 'ready':
    case 'deselect':
    case 'dismiss':
      return { type };
    case 'need':
      return isIndex(message.index) ? { type, index: message.index } : null;
    case 'pages':
      return isIndex(message.page) && isIndex(message.pages)
        ? { type, page: message.page, pages: message.pages }
        : null;
    case 'position': {
      const place = toPlace(message);
      return place && { type, ...place, end: message.end === true };
    }
    case 'select': {
      const start = toPlace(message.start);
      const end = toPlace(message.end);
      return isIndex(message.id) && start && end ? { type, id: message.id, start, end } : null;
    }
    case 'action':
      return isIndex(message.id) && ACTIONS.includes(message.name)
        ? { type, id: message.id, name: message.name as ToolbarAction }
        : null;
    default:
      return null;
  }
}
