/** Lets Node load the engine and core as Metro does: their imports name no file extension. Import it first. */
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/^\.{1,2}\//.test(specifier) && !/\.[a-z]+$/.test(specifier)) {
      for (const ending of ['.ts', '/index.ts']) {
        try {
          return nextResolve(specifier + ending, context);
        } catch {
          // Try the next ending.
        }
      }
    }
    return nextResolve(specifier, context);
  },
});
