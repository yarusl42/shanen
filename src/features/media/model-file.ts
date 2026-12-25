/** ivrit.ai's Hebrew training of Whisper Large v3 Turbo (Apache 2.0), at a fixed revision. */
export const MODEL = {
  url: 'https://huggingface.co/ivrit-ai/whisper-large-v3-turbo-ggml/resolve/2130c78e4a9cb4914cc4df91a1c3031407789705/ggml-model.bin',
  sha256: 'c8090411113357097bfafc2b8e228ec1639fa7f5fe4ecb5d054ac0ccef8641b1',
  bytes: 1_624_555_275,
  /** Saved with transcripts. */
  version: 'ivrit-ai/whisper-large-v3-turbo',
};

/**
 * The model above takes every language for Hebrew. This one, Whisper Base (MIT) in 5 bits, is only
 * used to find out what is spoken.
 */
export const LANGUAGE_MODEL = {
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base-q5_1.bin',
  sha256: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898',
  bytes: 59_707_625,
};

export const MODELS = [LANGUAGE_MODEL, MODEL];
export const DOWNLOAD_BYTES = MODELS.reduce((sum, { bytes }) => sum + bytes, 0);
