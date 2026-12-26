# Trading desk: reference

Trading desk is a stock research and portfolio tracking web app that runs on your own computer. This is the
reference for people who want to look inside. For installing and using it, read `README.md`.

**Not financial advice.** Everything the app shows is information for research and education. Nothing in it
is a recommendation to buy or sell anything. Figures come from public data sources that can be wrong, late or
missing, and models and AI output can be wrong. Most people who trade actively lose money.

## What is in it

| Part | Technology |
|------|------------|
| Web app | Next.js 16 (App Router), React 19, TypeScript, MUI 9 (Tailwind 4 is installed only for its base reset; pages use MUI and `globals.css`) |
| Charts | lightweight-charts, recharts, the TradingView embed |
| Database | PostgreSQL 16 through Prisma 7 (the `PrismaPg` adapter) |
| Cache and rate limits | Redis 8 (falls back to memory when Redis is down) |
| Login | Own cookie session: a signed JWT (jose) whose SHA-256 is stored in the `sessions` table, bcrypt passwords |
| Market data | Yahoo Finance (no key), public RSS feeds, SEC EDGAR, Binance and CoinGecko public endpoints; optional FMP and FRED keys |
| AI (optional, off by default) | An Ollama server you run yourself |
| Tests | Vitest |

## Folders

| Path | Contents |
|------|----------|
| `src/app/(app)` | The pages with the menu; one layout keeps the menu mounted between pages |
| `src/app` | `/login`, `/setup`, error pages and the API routes (`src/app/api/**/route.ts`) |
| `src/components` | Shared UI (shell, sidebar, charts, tickers) |
| `src/lib` | Auth, cache, rate limits, validation, setup and demo data |
| `src/lib/services` | Domain logic: quotes, scanners, risk views, broker sync, PDF import, journal, returns |
| `src/lib/learn` | Trading School lessons |
| `prisma` | `schema.prisma` and `migrations/` |
| `docker`, `database` | Start scripts of the containers, the database login script |
| `tests` | Vitest suites |

## Pages

| Menu group | Pages |
|------------|-------|
| Overview | Overview (`/dashboard`) |
| Portfolio | Positions, Performance, Analytics, Rebalance, Goals |
| Watchlists | Watchlists, Alerts |
| Find ideas | Scanner, In play, Screener, Signals, Setups, Relative strength, Opening range |
| Markets | Market, Charts, News, Economy, Earnings, Crypto, Options |
| Plan a trade | Trade plan, Position size, Compare, Backtest, AI analyst |
| Risk | Risk sheet, Stress test, Exposure, Events |
| Records | Trades, Journal, Lots and realised (CSV export on each), Dividends |
| Learn | Trading School (`/learn`, lessons at `/learn/<slug>`) |
| Broker sync | Broker sync (`/ibkr`) |
| Settings | Settings (`/settings`): the base currency |

The stock page is `/stock/<ticker>`; open it from search (Ctrl+K) or from a ticker anywhere. The list is built
from `src/lib/nav.ts`, and a test keeps it in step with the pages on disk.

Pages that need your holdings (Portfolio, Performance, the Risk pages, Goals, Rebalance) show a message until
a portfolio exists. The demo account fills them.

## First start and login

1. `/setup` is shown while no login exists. It offers the demo, or a login of your own (email and a password of
   at least 12 characters).
2. The demo is a user with the role `DEMO`. Nobody can sign in to it with a password; the session made on the
   setup page is the only way in. When the session ends (24 hours), `/login` sends you back to `/setup`, where
   the demo opens again.
3. Creating your own login deletes the demo and its data. The first login is an administrator.
4. After a login exists, `/api/setup` answers 409 for good.

There is no default password anywhere. The passwords and keys of the installation (database, Redis, session
signing key, cron secret) are made once by the `secrets` container and kept in a Docker volume. On every start it
copies to each service (database, migration, Redis, app) a volume with only the secrets that service needs.

## Data model (Prisma)

`User`, `Session`, `Portfolio`, `Position`, `Trade`, `Lot`, `Dividend`, `CashFlow`, `PortfolioSnapshot`,
`Watchlist`, `WatchlistItem`, `Alert`, `JournalEntry`, `ImportBatch`, `AIChat`, `AIMessage`, `LessonProgress`,
`StressScenario`, and market-data caches (`PriceDaily`, `PriceSeries`, `FxDailyEcb`, `EtfLookthrough`,
`EventCache`, `ExchangeRate`). Money is stored per row in its own currency; the app converts to the base currency of the user for totals
(`User.baseCurrency`: USD, EUR or GBP, euro by default). Live totals use Yahoo Finance rates, the risk views use ECB
rates crossed through the euro. Snapshots and cash flows are stored in the base currency; changing it multiplies
them once by the current rate (`src/lib/services/baseCurrency.ts`). Money and share counts are exact decimals in the database (`numeric`: cash amounts with 4
decimals, unit prices and share counts with 8). `src/lib/prisma.ts` turns them into numbers in one place when
rows are read, so the calculation code works on numbers; sums that must stay exact are done in SQL. Daily
prices, exchange rates, fund weights and alert thresholds are floating point because they are measurements.

A `Lot` is a cost-basis lot: open, or closed with a realised gain. The Lots page can rebuild lots from trades
(first in, first out, or last in, first out). Books filled by the broker sync or by a PDF import keep the
broker's own results and are never rebuilt.

## Optional parts

Everything below is optional and says so in the app when it is missing.

| Feature | Needs | Without it |
|---------|-------|------------|
| Earnings and Dividends calendars, Compare, sector and country breakdown, company profile, ratios, DCF value | `FMP_API_KEY` | The page shows a note that the key is missing; the fields stay empty |
| Macro page (FRED series) | `FRED_API_KEY` | Those series show a message; World Bank, IMF and DBnomics need no key |
| Insider trades, past earnings dates | `SEC_EDGAR_USER_AGENT` | Skipped; earnings history falls back to Yahoo |
| AI analyst, market brief, news read, trade review, bull/bear score, PDF import | Ollama server, `LLM_PROVIDER=ollama`, `OLLAMA_MODEL` | The page or button says AI is switched off |
| Broker sync (Trading 212, Interactive Brokers) | Read-only API keys | The Broker Sync page shows "Not configured" |
| Telegram messages for alerts | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Alerts show inside the app only |

## Brokers: read only

Broker code lives in `src/lib/services/brokerSync.ts` and is the only file that talks to a broker host. It
sends `GET` requests for the account summary, positions, order history, dividends and cash history of
Trading 212, and downloads one Flex report from Interactive Brokers. No code path places, changes or cancels
an order. `tests/lib/brokers-read-only.test.ts` fails if that changes.

## Security notes

- The app listens on `127.0.0.1` only. Requests with an unknown `Host` header get 421.
- All state-changing API calls need a same-origin `Origin` header.
- Login attempts are rate-limited and accounts lock after repeated failures.
- The database login used by the app can read and write rows but cannot change tables; migrations run in a
  separate one-shot container with the admin login.
- Secrets are never in the image or in the repository; they are in a Docker volume.
- The login cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` only when the request came over https (a proxy sets `X-Forwarded-Proto`) or `COOKIE_SECURE=true`.
- The content policy lets images load from any https host (news thumbnails) and allows inline styles, because MUI needs them. Scripts use a per-request nonce.

If you put the app behind a reverse proxy or expose it beyond your own computer, you are responsible for TLS,
authentication in front of it, and for setting `EXTRA_ALLOWED_HOSTS` and `TRUST_PROXY_HOPS` in `.env`.

## Settings

The base currency is chosen at setup and changed on the Settings page (`/settings`, `PUT /api/settings`). The rest is
in `.env.example`. Every setting there is optional.

## Commands

```bash
npm ci --include=dev          # install
npx prisma generate           # client for your editor and the tests
node node_modules/typescript/bin/tsc --noEmit   # types
npm run lint
npm test
npm run build
```
