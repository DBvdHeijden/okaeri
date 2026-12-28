// Asks a worker something and waits for its answer. Messages without an id are news, for `onNews`.
export function client<Ask extends object, Answer>(worker: Worker, onNews: (news: never) => void = () => {}) {
  const waiting = new Map<number, { resolve: (answer: Answer) => void; reject: (error: Error) => void }>();
  let asked = 0;
  worker.onmessage = ({ data }) => {
    const asker = waiting.get(data.id);
    if (!asker) return onNews(data as never);
    waiting.delete(data.id);
    if (data.error) asker.reject(new Error(data.error));
    else asker.resolve(data);
  };
  worker.onerror = (event) => {
    for (const { reject } of waiting.values()) reject(new Error(event.message || "a worker stopped"));
    waiting.clear();
  };
  return (ask: Ask) =>
    new Promise<Answer>((resolve, reject) => {
      const id = ++asked;
      waiting.set(id, { resolve, reject });
      worker.postMessage({ id, ...ask });
    });
}
