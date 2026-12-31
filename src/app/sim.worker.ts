/// <reference lib="webworker" />
import { runBatch, type SimConfig, type SimInput } from "../../supabase/functions/simulate/core";

self.onmessage = (
  e: MessageEvent<{ id: number; input: SimInput; config: SimConfig; index: number }>,
) => {
  const { id, input, config, index } = e.data;
  self.postMessage({ id, batch: runBatch(input, config, index) });
};
