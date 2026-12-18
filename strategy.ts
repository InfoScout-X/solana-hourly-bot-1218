// Solana hourly paper bot (agent-fun/bars-replay/v1), Dec 18 build.
// Paper only: 10,000 USDC simulated over 72 forward hourly bars,
// long only, no wallet, no network, deterministic. A paid place
// needs net PnL above the house buy-and-hold baseline (equal slice
// of all seven symbols on the first bar, never trades again), at
// least 8 trades, and drawdown at most 25%.
//
// Hello/batch/orders protocol: the grader sends a hello, then one
// batch per hourly bar; this module answers with paper orders.
//
// Shape: own most of the baseline's book from the first open, then
// rotate into the strongest names and out of the rest. Starting in
// cash donates the first day to buy-and-hold in a rising final
// window with no warm-up; starting fully invested loses hour for
// hour in a falling one until the first rotation sells into the
// hole. A partial initial book splits the difference: most of an
// immediate rally is owned, part of an immediate drop is dodged,
// and the cash funds the first rotation's concentration.
//
// Rotation is plain cross-sectional momentum: rank by trailing
// return, hold the top names with a positive return at a fixed
// weight under the house cap, everything else to cash. In a broad
// downtrend few names qualify and gross exposure collapses on its
// own; in a broad uptrend the leaders concentrate where the
// baseline is diluted across all seven symbols. A deadband skips
// dust resizes; sells go first and buys wait one bar for the
// proceeds, because fills land at the next open and same-reply
// buys cannot spend sell proceeds.
//
// Dec 18 re-tune on this kit's dev window (dataset hash verified
// against kit.json before replay): the carried-over shape (65%
// initial, 12-bar lookback) replayed -268.76 USDC; 60% initial
// alone -254.54, 18-bar lookback alone -251.26, both together
// -235.23 USDC, best of the sweep (initial 70%, top 3 and 24%
// weight all worse; see README). Fewer, bigger, slower decisions
// beat churn; fees punish reacting to every hourly wiggle.

import {
  type BarsState,
  type Batch,
  type OrderInput,
} from './vendor/makefun-bars.ts';

// ------------------------------------------------------------------ tuning

const INITIAL_GROSS = 0.6; // Dec 18 sweep: 0.65 -> 0.60
const LOOKBACK_BARS = 18; // Dec 18 sweep: 12 -> 18, slower signal
const REBALANCE_BARS = 24;
const TOP_N = 4;
const TARGET_WEIGHT = 0.22; // house cap 0.25; leave fill headroom
const DEADBAND = 0.02; // of equity
const MIN_TRADE_FRACTION = 0.004;
const MAX_SLIPPAGE_BPS = 300;

// ------------------------------------------------------------------
// strategy

export interface Strategy {
  onBatch(state: BarsState, batch: Batch): OrderInput[];
}

export function createStrategy(): Strategy {
  const closes = new Map<string, number[]>();
  let started = false;
  let pendingBuys: Map<string, number> | null = null;

  function observe(batch: Batch): void {
    for (const bar of batch.bars) {
      const list = closes.get(bar.symbol) ?? [];
      const close = Number(bar.c);
      if (close > 0) list.push(close);
      closes.set(bar.symbol, list);
    }
  }

  function currentWeight(state: BarsState, symbol: string): number {
    const held = state.positions.get(symbol);
    if (held === undefined || state.equity <= 0n) return 0;
    return Number(state.value(symbol, held.qty)) / Number(state.equity);
  }

  function trailingReturn(symbol: string): number | null {
    const list = closes.get(symbol);
    if (list === undefined || list.length <= LOOKBACK_BARS) return null;
    const then = list[list.length - 1 - LOOKBACK_BARS]!;
    return then > 0 ? list[list.length - 1]! / then - 1 : null;
  }

  /** Top positive-momentum names at target weight; the rest is cash. */
  function targets(state: BarsState): Map<string, number> {
    const ranked: { symbol: string; ret: number }[] = [];
    for (const { symbol } of state.hello.symbols) {
      if (state.close(symbol) === null) continue;
      const ret = trailingReturn(symbol);
      if (ret !== null) ranked.push({ symbol, ret });
    }
    // Stable sort: ties keep universe order, so runs agree.
    ranked.sort((a, b) => b.ret - a.ret);
    const want = new Map<string, number>();
    for (const { symbol, ret } of ranked.slice(0, TOP_N)) {
      if (ret > 0) want.set(symbol, TARGET_WEIGHT);
    }
    return want;
  }

  function sellOrders(state: BarsState, want: Map<string, number>): OrderInput[] {
    const orders: OrderInput[] = [];
    for (const [symbol, held] of state.positions) {
      const target = want.get(symbol) ?? 0;
      const weight = currentWeight(state, symbol);
      if (weight - target <= DEADBAND) continue;
      const excess = weight > 0 ? Math.min(1, (weight - target) / weight) : 1;
      const qty =
        excess >= 0.999
          ? held.qty
          : (held.qty * BigInt(Math.round(excess * 1_000_000))) / 1_000_000n;
      if (qty <= 0n) continue;
      orders.push({ side: 'sell', symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
    }
    return orders;
  }

  function buyOrders(state: BarsState, want: Map<string, number>): OrderInput[] {
    const orders: OrderInput[] = [];
    let cash = state.cash;
    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);
    const ranked = [...want.entries()].sort((a, b) => b[1] - a[1]);
    for (const [symbol, target] of ranked) {
      if (orders.length >= state.hello.caps.max_orders_per_bar) break;
      const gap = target - currentWeight(state, symbol);
      if (gap <= DEADBAND && state.positions.has(symbol)) continue;
      if (gap < MIN_TRADE_FRACTION) continue;
      let notional = BigInt(Math.floor(gap * Number(state.equity)));
      const room = state.weightRoom(symbol);
      if (notional > room) notional = room;
      if (notional > cash) notional = cash;
      if (notional < minNotional) continue;
      orders.push({
        side: 'buy',
        symbol,
        notional_quote_units: notional,
        max_slippage_bps: MAX_SLIPPAGE_BPS,
      });
      cash -= notional;
    }
    return orders;
  }

  function initialBuys(state: BarsState): OrderInput[] {
    const priced = state.hello.symbols
      .map((s) => s.symbol)
      .filter((symbol) => state.close(symbol) !== null);
    if (priced.length === 0) return [];
    const each = Math.min(TARGET_WEIGHT, INITIAL_GROSS / priced.length);
    return buyOrders(state, new Map(priced.map((symbol) => [symbol, each])));
  }

  function onBatch(state: BarsState, batch: Batch): OrderInput[] {
    observe(batch);
    if (state.warmingUp) return [];

    if (!started) {
      const orders = initialBuys(state);
      if (orders.length > 0) started = true;
      return orders;
    }

    if (pendingBuys !== null) {
      const want = pendingBuys;
      pendingBuys = null;
      return buyOrders(state, want);
    }

    const seq = batch.seq - state.warmupBars;
    const isRebalance =
      seq >= LOOKBACK_BARS && (seq - LOOKBACK_BARS) % REBALANCE_BARS === 0;
    if (!isRebalance) return [];

    const want = targets(state);
    const sells = sellOrders(state, want);
    if (sells.length > 0) {
      pendingBuys = want;
      return sells.slice(0, state.hello.caps.max_orders_per_bar);
    }
    return buyOrders(state, want);
  }

  return { onBatch };
}

// Notes, Dec 18 build. Signals use only closed hourly bars already
// seen, so there is no look-ahead. Position size is fixed fractions,
// never scaled after wins; no leverage, no shorting, no averaging
// down. The dev window is a falling tape where beating buy-and-hold
// is the easy regime; the final 72 bars are unseen and may rise, in
// which case this build lags a fully invested baseline by design,
// in exchange for surviving the falling case. Constants are frozen
// after the dev sweep; no wall clock or randomness anywhere, so
// rerunning the replay reproduces the same trades exactly.
