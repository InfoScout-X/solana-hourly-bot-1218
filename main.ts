// Paper-replay entrypoint, Dec 18 Solana hourly build.
// The grader runs `node /bot/main.ts`, sends a hello (10,000 USDC
// paper capital, seven symbols, caps and fees), then one batch per
// hourly bar, and reads back paper orders per batch. Simulated
// only: no wallet, no network, no real trading.
// Wiring only; vendor/makefun-bars.ts is the kit SDK copied byte
// for byte, strategy.ts decides every order. Revised Dec 18:
// wiring unchanged, only strategy constants moved after the sweep.

import { runBars } from './vendor/makefun-bars.ts';
import { createStrategy } from './strategy.ts';

const strategy = createStrategy();

await runBars({
  onBatch: (state, batch) => strategy.onBatch(state, batch),
});
