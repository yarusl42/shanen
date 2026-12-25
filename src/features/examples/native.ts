import { requireOptionalNativeModule } from 'expo';

import type { LoadModel, NativeModelFiles } from './service';

/** From modules/example-model. Null where that is not compiled in, such as Expo Go. */
export const nativeModelFiles = requireOptionalNativeModule<NativeModelFiles>('ExampleModel');

export const loadModel: LoadModel = async (path) => {
  // Loaded late, since Expo Go does not have its native part.
  const { initLlama } = await import('llama.rn');
  const context = await initLlama({
    model: path,
    n_ctx: 1536,
    n_batch: 512,
    n_parallel: 1,
    n_threads: 4,
    n_gpu_layers: 0,
    // llama.cpp rearranges the weights for the CPU. A mapped file would be in memory next to them.
    use_mmap: false,
    use_mlock: false,
  });
  return {
    async complete({ prompt, grammar, maxTokens, temperature, seed }) {
      const { text } = await context.completion({
        prompt,
        grammar,
        n_predict: maxTokens,
        temperature,
        top_k: 20,
        top_p: 0.95,
        seed,
        stop: ['<|im_end|>', '<|endoftext|>'],
      });
      return text;
    },
    stop() {
      context.stopCompletion().catch(() => {});
    },
    release: () => context.release(),
  };
};
