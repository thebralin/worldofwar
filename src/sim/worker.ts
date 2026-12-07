// Web Worker симуляции (одиночная игра): держит игровой цикл отдельно от отрисовки.
import type { FromSim, ToSim } from '../data/types';
import { SimRunner } from './runner';

const post = (m: FromSim) => (self as unknown as Worker).postMessage(m);
const runner = new SimRunner(post);

self.onmessage = (e: MessageEvent<ToSim>) => {
  const reply = runner.handle(e.data);
  if (reply) post(reply);
};
