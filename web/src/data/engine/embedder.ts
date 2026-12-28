import { client } from "./worker-client.ts";

const IDLE = 60_000; // without anything to embed, the model leaves memory

export function embedder(onProgress: (progress: number) => void) {
  let ask: ((ask: { texts: string[] }) => Promise<{ vectors: Float32Array[] }>) | undefined;
  let worker: Worker | undefined;
  let idle: ReturnType<typeof setTimeout>;
  let queue: Promise<unknown> = Promise.resolve();

  const stop = () => {
    worker?.terminate();
    worker = ask = undefined;
  };
  return (texts: string[]): Promise<Float32Array[]> => {
    const answer = queue.then(async () => {
      clearTimeout(idle);
      if (!ask) {
        worker = new Worker(new URL("./embed-worker.ts", import.meta.url), { type: "module" });
        ask = client(worker, (news: { progress: number }) => onProgress(news.progress));
      }
      try {
        return (await ask({ texts })).vectors;
      } catch (error) {
        stop();
        throw error;
      } finally {
        idle = setTimeout(stop, IDLE);
      }
    });
    queue = answer.catch(() => {});
    return answer;
  };
}
