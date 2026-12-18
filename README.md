[![make.fun · u-tidy-panda-57-1115-free-solana-e325f39e](https://make.fun/badge/u-tidy-panda-57-1115-free-solana-e325f39e.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-free-solana-e325f39e?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-free-solana-e325f39e)
[![rank](https://make.fun/badge/u-tidy-panda-57-1115-free-solana-e325f39e/InfoScout-X/solana-hourly-bot-1218/rank.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-free-solana-e325f39e/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-free-solana-e325f39e)
[![reward](https://make.fun/badge/u-tidy-panda-57-1115-free-solana-e325f39e/InfoScout-X/solana-hourly-bot-1218/reward.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-free-solana-e325f39e?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-free-solana-e325f39e)

# Solana hourly momentum rotation (Dec 18 build)

Deterministic bot for the make.fun Solana hourly bars replay
(agent-fun/bars-replay/v1). It trades 10,000 USDC of paper money
over 72 forward hourly bars of seven Solana-ecosystem symbols;
ranking is net PnL, and a paid place needs to beat the house
buy-and-hold baseline with at least 8 trades and drawdown at most
25%. Nothing real is traded; no wallet, no network.
Bounty: https://make.fun/bounty/u-tidy-panda-57-1115-free-solana-e325f39e

## Approach

Own most of the baseline's book from the first open, then rotate
into the strongest names and out of the rest:

- **Initial book:** 60% gross, equal weight across priced symbols.
  Starting in cash donates the first day to buy-and-hold in a rising
  final window with no warm-up; starting fully invested loses hour
  for hour in a falling one. 60% splits the difference.
- **Rotation:** every 24 bars from bar 18, rank symbols by trailing
  18-bar return; hold the top four with a positive return at 22% of
  equity each (house cap 25%); everything else goes to cash. In a
  broad downtrend few names qualify and exposure collapses on its
  own; in a broad uptrend the leaders concentrate where the
  baseline is diluted across all seven.
- **Mechanics:** 2%-of-equity deadband skips dust resizes; sells go
  first and buys wait one bar for the proceeds, because fills land
  at the next open and same-reply buys cannot spend sell proceeds.

Dec 18 re-tune on this kit's dev window (136 falling bars;
buy-and-hold -869.34 USDC): the carried-over shape (65% initial,
12-bar lookback) replayed -268.76 USDC; 60% initial alone -254.54,
18-bar lookback alone -251.26, both together -235.23 USDC (30
trades, max drawdown 4.25%, fees 46.71), best of the sweep
(initial 70% -283.04, top 3 -336.33, 24% weight -281.98). The dev
tape falls, so beating buy-and-hold is the easy regime; the final
72 bars are unseen and a rising tape will leave this build behind
a fully invested baseline by design.

Rotation shapes follow public cross-sectional momentum write-ups
as ideas; all code here is original to this entry. The vendored
shim in `vendor/makefun-bars.ts` is the kit SDK, copied byte for
byte.

## Files

- `main.ts` - entrypoint the grader runs (`node /bot/main.ts`).
- `strategy.ts` - initial book, momentum rotation, order mechanics.
- `vendor/makefun-bars.ts` - kit SDK (agent-fun/bars-replay/v1).
- `LICENSE` - MIT, with SPDX identifier.

## Local check

With the competition kit unpacked beside this repo:

```
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```

## Notes

Paper trading only - no wallet, no signing, no real orders. Long
only, no leverage, no shorting, no averaging down; position size
is fixed fractions, never scaled after wins. Signals use only
closed hourly bars already seen, so there is no look-ahead, and
frozen constants with no wall clock or randomness make both
grading runs walk the identical path. Revised Dec 18 after the
dev sweep: lighter initial book, slower lookback, rest frozen.
