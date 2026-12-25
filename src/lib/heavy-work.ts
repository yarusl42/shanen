/**
 * The models for transcripts and for examples each take more than a gigabyte of memory. Only one of
 * them may be loaded at a time.
 */
let transcribing = false;

export const isTranscribing = () => transcribing;

export function setTranscribing(value: boolean) {
  transcribing = value;
}
