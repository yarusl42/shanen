/**
 * Takes the place of `safe-buffer` in whisper.rn, see metro.config.js. The package would need a
 * polyfill for it, but uses it only for sound in base64, which this app never passes.
 */
exports.Buffer = {
  from() {
    throw new Error('Pass sound to whisper.rn as an ArrayBuffer');
  },
};
