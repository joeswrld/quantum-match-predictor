import type { Batch, SimConfig, SimInput } from "../../supabase/functions/simulate/core";

/** A few web workers that compute batches; results are the same as on one thread. */
export function workerPool(input: SimInput, config: SimConfig) {
  const workers = Array.from(
    { length: config.parallel },
    () => new Worker(new URL("./sim.worker.ts", import.meta.url), { type: "module" }),
  );
  const execute = (indices: number[]) =>
    Promise.all(
      indices.map(
        (index, i) =>
          new Promise<Batch>((resolve, reject) => {
            const w = workers[i % workers.length]!;
            const done = (e: MessageEvent<{ id: number; batch: Batch }>) => {
              if (e.data.id !== index) return;
              w.removeEventListener("message", done);
              resolve(e.data.batch);
            };
            w.addEventListener("message", done);
            w.onerror = () => reject(new Error("A simulation worker stopped"));
            w.postMessage({ id: index, input, config, index });
          }),
      ),
    );
  return { execute, close: () => workers.forEach((w) => w.terminate()) };
}
