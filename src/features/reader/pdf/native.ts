import { requireOptionalNativeModule } from 'expo';

/**
 * The characters of a page as PDFium reports them, in no reliable order. Character `n` of `text`
 * has its box (left, bottom, right, top) at `boxes[n * 4]` and its font size at `sizes[n]`, all in
 * tenths of a point from the bottom left corner of the unrotated page.
 */
export type PageContent = {
  /** In points, as displayed. */
  width: number;
  height: number;
  /** Quarter turns clockwise. */
  rotation: number;
  text: string;
  boxes: number[];
  sizes: number[];
  /** A small picture of the page: one string per row, `#` for dark and a space for light. */
  ink: string[];
};

export type RecognizedWord = {
  text: string;
  /** 0 to 100. */
  confidence: number;
  /** Left, top, right, bottom in pixels. */
  box: [number, number, number, number];
  /** Whether a line or a paragraph starts here. */
  line: boolean;
  paragraph: boolean;
};

export type RecognizedPage = { width: number; height: number; words: RecognizedWord[] };

/** Page numbers start at 0 here. Replaced by a fake in tests. */
export type NativePdf = {
  /** The name of a file chosen in another app. Null when that app does not say. */
  getFileName(address: string): Promise<string | null>;
  getPageCount(path: string): Promise<number>;
  /** JSON of PageContent. */
  readPage(path: string, index: number): Promise<string>;
  /** Saves the page as a JPEG picture. */
  renderPage(path: string, index: number, width: number, target: string): Promise<void>;
  closeDocument(): Promise<void>;
  /** JSON of RecognizedPage. */
  recognizePage(path: string, index: number, languages: string): Promise<string>;
  stopRecognition(): void;
  releaseRecognizer(): Promise<void>;
  hasLanguage(language: string): Promise<boolean>;
  /** Resolves to false when cancelled. */
  downloadLanguage(language: string, url: string, sha256: string): Promise<boolean>;
  cancelDownload(): void;
  deleteLanguages(): Promise<void>;
  addListener(event: 'onDownloadProgress', listener: (event: { bytes: number }) => void): {
    remove(): void;
  };
};

/** From modules/pdf-text. Null where that is not compiled in, such as Expo Go. */
export const nativePdf = requireOptionalNativeModule<NativePdf>('PdfText');
