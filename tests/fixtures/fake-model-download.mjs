// Test-only server preload. A slow fake HTTPS response drives cancellation
// through the real local HTTP endpoint without downloading model weights.
import { INPAINT_MODEL } from '../../image-model-setup.mjs';
const original=globalThis.fetch;
globalThis.fetch=async (url,options) => {
  if(String(url)!==INPAINT_MODEL.url) return original(url,options);
  return new Response(new ReadableStream({
    async pull(controller) {
      await new Promise(resolve=>setTimeout(resolve,5));
      controller.enqueue(new Uint8Array(64*1024));
    },
  }),{headers:{'content-length':String(INPAINT_MODEL.bytes)}});
};
