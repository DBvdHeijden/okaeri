// EmbeddingGemma 2 on the graphics card. In a worker of its own, so stopping the worker frees the model's memory.
import { AutoConfig, AutoModel, AutoTokenizer, env, type PreTrainedModel, type PreTrainedTokenizer } from "@huggingface/transformers";
import runtime from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import runtimeWasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";

env.backends.onnx.wasm!.wasmPaths = { mjs: runtime, wasm: runtimeWasm }; // ours, rather than from a CDN

const MODEL = "onnx-community/embeddinggemma-2-ONNX";
const REVISION = "daa72c51243991dfcaf9f9137d2c573d8f7790c0"; // the same as app/embed.py
const MAX_TOKENS = 256;
const TOKENIZER_SHARE = 0.16; // of the download: 32 of about 200 MB

type Loaded = [PreTrainedTokenizer, PreTrainedModel];
let loading: Promise<Loaded> | undefined;

async function load(): Promise<Loaded> {
  const adapter = await (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu?.requestAdapter();
  if (!adapter) throw new Error("This browser can't run the model: it has no WebGPU.");
  self.postMessage({ progress: 0, step: "tokenizer" });
  // Only the text part: images and sound are models of their own.
  const config = await AutoConfig.from_pretrained(MODEL, { revision: REVISION });
  Object.assign(config, { vision_config: null, audio_config: null });
  // One number for both downloads. Each has one big file; the small ones don't count.
  const counting = (from: number, to: number, step?: "tokenizer") => (p: { status: string; loaded?: number; total?: number }) => {
    if (p.status === "progress" && p.total && p.total > 1e6) self.postMessage({ progress: from + (to - from) * ((p.loaded ?? 0) / p.total), step });
  };
  const tokenizer = await AutoTokenizer.from_pretrained(MODEL, { revision: REVISION, progress_callback: counting(0, TOKENIZER_SHARE, "tokenizer") });
  const model = await AutoModel.from_pretrained(MODEL, {
    revision: REVISION,
    config,
    device: "webgpu",
    dtype: adapter.features.has("shader-f16") ? "q4f16" : "q4",
    progress_callback: counting(TOKENIZER_SHARE, 1),
  });
  return [tokenizer, model];
}

self.onmessage = async ({ data }: MessageEvent<{ id: number; texts: string[] }>) => {
  try {
    const [tokenizer, model] = await (loading ??= load());
    const inputs = await tokenizer(data.texts, { padding: true, truncation: true, max_length: MAX_TOKENS });
    const { sentence_embedding: all } = await model(inputs);
    const size = all.dims[1];
    self.postMessage({ id: data.id, vectors: data.texts.map((_, i) => (all.data as Float32Array).slice(i * size, (i + 1) * size)) });
  } catch (error) {
    loading = undefined;
    self.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) });
  }
};
