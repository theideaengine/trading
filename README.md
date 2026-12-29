# Trading desk

[![Tests](https://github.com/theideaengine/trading/actions/workflows/ci.yml/badge.svg)](https://github.com/theideaengine/trading/actions/workflows/ci.yml)

Stock research and portfolio tracking that runs on your own computer, by The Idea Engine.

![The overview page with demo data: today's result over a harbour picture, positions, the market and what moves today](docs/screenshot.webp)

It shows quotes and charts, scans the market for movers, tracks your portfolio, dividends, realised results
and a trade journal, and has a risk view of what you hold. Your data stays in a database on your machine.

**Not financial advice.** Trading desk shows information for research and education. Nothing in it is a
recommendation to buy or sell anything. Prices and figures come from public sources and can be wrong, late
or missing. AI output, if you switch it on, can be wrong too. Most people who trade actively lose money. You
are responsible for your own decisions.

The app only reads. It never places, changes or cancels an order at any broker.

## What you need

- [Docker](https://docs.docker.com/get-docker/) (Docker Desktop on Windows or Mac, Docker Engine on Linux)
  with Docker Compose.
- About 3 GB of free disk space and an internet connection (the first start downloads and builds the images;
  market data comes from the internet).

You do not need to install Node, a database, or anything else.

## Start

Docker has to be running. Open a terminal and run:

```bash
git clone https://github.com/theideaengine/trading.git
cd trading
docker compose up -d
```

No git? On the GitHub page choose **Code**, then **Download ZIP**, unpack it, open a terminal in that folder and run only the last line.

Open <http://localhost:3173>.

The first start builds the app and takes a few minutes. Later starts take seconds. Nothing has to be filled
in: the passwords and keys are made for you the first time and stay on your computer. Each part of the app can read
only the ones it needs.

The first page offers two ways:

- **Look around with demo data.** An invented brokerage account with trades, dividends and a history, so every
  page shows something. Change anything you like.
- **Start with my own account.** Create a login (an email and a password of at least 12 characters). The demo
  is deleted when you do this. There is no password reset by email, so write the password down.

Only your own computer can reach the app (it listens on 127.0.0.1). Create your login (or open the demo) right
away: until a login exists, anyone who can open that address on this computer can create it.

## Stop, update, back up, delete

| | |
|---|---|
| Stop | `docker compose down` (your data stays) |
| Start again | `docker compose up -d` |
| Update | `git pull`, then `docker compose up -d --build` |
| Back up | See "Back up and restore" below |
| Restore | See "Back up and restore" below |
| Another port | Put `PORT=8080` into a file named `.env`, then `docker compose up -d` |
| Delete everything | `docker compose down -v` (removes the database and the keys; this cannot be undone) |

Do not delete only the `secrets` volume: the database was created with the passwords in it and would no longer
open.

### Back up and restore

These commands work the same in PowerShell, Command Prompt, Git Bash, macOS and Linux. The file is written
inside the database container and then copied out, so no shell can change its encoding, and the database
commands run through `sh -c` so Git Bash on Windows cannot rewrite the `/tmp` path.

Back up into `backup.sql` in this folder (copy it somewhere safe afterwards):

```bash
docker compose exec -T db sh -c "pg_dump -U postgres --clean --if-exists -f /tmp/backup.sql trading_db"
docker compose cp db:/tmp/backup.sql backup.sql
docker compose cp app:/app/data/journal journal-backup
```

The last line copies the screenshots of your journal into the folder `journal-backup`; they are files, not part
of the database.

Restore `backup.sql` (this replaces what the app holds now). The database already has its tables after the
first start; the backup starts with `DROP TABLE IF EXISTS`, so it replaces them:

```bash
docker compose up -d
docker compose stop app
docker compose cp backup.sql db:/tmp/backup.sql
docker compose exec -T db sh -c "psql -U postgres -d trading_db -v ON_ERROR_STOP=1 -q -f /tmp/backup.sql"
docker compose up -d
docker compose cp journal-backup/. app:/app/data/journal
docker compose run --rm --no-deps -T -u root --cap-add CHOWN app chown -R nextjs /app/data/journal
```

The first line is only needed on a computer where the app has never started. `stop app` keeps anything from
writing while the data is replaced, and the second `up -d` lets the migrations bring an older backup up to date.
The last two lines put the journal screenshots back and give them to the app again (copied files belong to root, and the
app could not delete them); leave both out if you have none.

The passwords are not in the backup. They stay in this computer's `secrets` volume, so you can restore on a
computer that has a different set of passwords.

## What works without any setup

Quotes, charts, news, scanners, the screener, the risk pages, the journal, lots and realised results, the
learning course, the demo, and your own portfolio entered by hand or imported from a Trading 212 or Interactive
Brokers CSV file.

The **Earnings** and **Dividends** calendars, **Compare**, the sector and country breakdown of a portfolio and the
company ratios on a stock page are not on this list: they need a free Financial Modeling Prep key (next section).
Those pages say so when the key is missing.

## What is in the menu

| Menu group | Pages |
|------------|-------|
| Overview | Overview with the positions on the picture |
| Portfolio | Positions, Performance, Analytics (optimiser), Rebalance, Goals |
| Watchlists | Watchlists, Alerts (price, daily change, portfolio value, earnings date; Telegram optional) |
| Find ideas | Scanner, In play, Screener, Signals, Setups, Relative strength, Opening range |
| Markets | Market, Charts, News, Economy, Earnings, Crypto, Options |
| Plan a trade | Trade plan, Position size, Compare, Backtest, AI analyst |
| Risk | Risk sheet, Stress test, Exposure, Events |
| Records | Trades, Journal, Lots and realised, Dividends (each with a CSV export) |
| Learn | Trading School, 16 lessons |
| Broker sync | Read-only Trading 212 and Interactive Brokers sync |
| Settings | Base currency |

Press Ctrl+K anywhere to search pages and tickers.

### Base currency

Portfolio totals (value, profit and loss, dividend estimate, cash flows, performance history, the risk views) are shown in one
currency: US dollar, euro or pound. You pick it when you create your login and can change it later under
Settings. It defaults to the euro. The trade journal's totals are always in US
dollars, and lots and realised results are listed per currency. Prices stay in the currency they trade in and are converted with free
exchange rates (Yahoo Finance for live totals, ECB reference rates for the risk views); no key is needed.
When you change the currency, the stored daily history and cash flows are multiplied once by today's rate, so
returns and drawdowns keep their percentages and only the amounts change.

## Optional parts

Each one is off until you set it in a file named `.env` (copy `.env.example` and remove the `#` in front of
a line), then run `docker compose up -d` again. When a part is off, the page tells you what to set.

| Part | What it needs |
|------|---------------|
| Earnings and Dividends calendars, Compare, sector and country breakdown, company ratios, financial statements, DCF value | A free key from Financial Modeling Prep (`FMP_API_KEY`), see below |
| Macro page series from FRED | A free FRED key (`FRED_API_KEY`) |
| Insider trades and past earnings dates | `SEC_EDGAR_USER_AGENT` (a contact such as "Your Name you@example.com") |
| AI analyst, market brief, news read, trade review | [Ollama](https://ollama.com) on your computer, a model pulled, and `LLM_PROVIDER=ollama` plus `OLLAMA_MODEL` |
| Statement PDF import (experimental) | Ollama as above. It was built for one broker's layout of closed positions and financing lines; every row is shown for you to confirm, and other layouts may fail |
| Broker sync (Trading 212, Interactive Brokers) | Read-only API keys, see `.env.example` |
| Telegram messages for price alerts | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` |

Not tested: the broker sync against a real Trading 212 or Interactive Brokers account. It has run with invented data only,
so check the first sync against your broker's own figures. The app only reads; it cannot place an order.

The sync works with accounts kept in euro, US dollar or pound. An account in another currency is read too, but the
app has no exchange rate for it, so its value stays out of the totals and the app says so. For Interactive Brokers, add
the Account Information section (it names the account currency) and the field "FX Rate to Base" to your Flex query.

### Set the Financial Modeling Prep key

1. Create a free account at financialmodelingprep.com and copy your API key.
2. Copy `.env.example` to a file named `.env` in this folder, and set the line `FMP_API_KEY=your-key`.
3. Run `docker compose up -d` again. The Earnings and Dividends pages fill after a few seconds.

The free plan has a daily limit. When it runs out, the pages show what they have cached.

### Ollama

With AI on, text you send to the AI features goes to your own Ollama server and nowhere else. Docker Desktop on
Windows and macOS reaches an Ollama on the same computer without more setup. On Linux, Ollama listens on
127.0.0.1 only, which the container cannot reach. Start it with `OLLAMA_HOST=0.0.0.0` so it also listens on the
Docker network, and block port 11434 from other computers with your firewall.

## Develop

```bash
npm ci --include=dev
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db redis migrate
```

Read the two passwords, then create a `.env` in this folder (git ignores it) with the lines below:

```bash
docker compose exec db cat /run/tradingdesk/app_db_password
docker compose exec redis cat /run/tradingdesk/redis_password
```

```
DATABASE_URL=postgresql://trading_app:<app_db_password>@127.0.0.1:15473/trading_db
REDIS_URL=redis://:<redis_password>@127.0.0.1:16473
JWT_SECRET=<any random string of 32 or more characters>
```

```bash
npx prisma generate
npm run dev                                   # http://localhost:3173
node node_modules/typescript/bin/tsc --noEmit # types
npm run lint
npm test
npm run build
```

`DOCUMENTATION.md` explains how the code is organised. `LEARNING-PATH.md` is the study plan behind the
in-app Trading School.

## What has been tested

Measured on the machine this was built on (Windows 11, Docker Desktop):

- Type check, lint (no errors), the unit tests and a production build pass.
- A fresh `docker compose up -d` on empty volumes builds, runs the migrations and serves the setup page; the
  demo button opens the dashboard.
- Every page was opened in a headless Chromium at 1280, 768 and 390 pixels wide with the demo data, checking the
  browser console, failed requests and sideways overflow.

On GitHub (Linux), the type check, the lint and the unit tests run at every upload (`.github/workflows/ci.yml`).

Not tested: the whole app on Linux and macOS hosts, a real broker connection (no broker keys were used), Ollama (AI was only
tested in its "off" state and with mocked replies), and long-running use.

## Data sources and licences

Trading desk is released under the MIT licence (see `LICENSE`). Market data comes from Yahoo Finance, public
RSS feeds, SEC EDGAR, Binance and CoinGecko public endpoints, the World Bank and DBnomics, and, if you
add keys, Financial Modeling Prep and FRED. Their terms apply to that data. Charts use the TradingView embed.
The font is Outfit (SIL Open Font License, `public/fonts/OFL.txt`) and is part of the app. The harbour picture `public/harbour.webp` was made for The Idea Engine with an image model (Z-Image Turbo). Check each provider's terms
before using the data for anything other than your own research.

## Help and more apps

Faults, questions and ideas: [open an issue](https://github.com/theideaengine/theideaengine/issues/new/choose). Issues are public, so leave out private data. Security problems: see [`SECURITY.md`](SECURITY.md).

More from The Idea Engine, all free and running on your own PC:

- [Spending tracker](https://github.com/theideaengine/spendtrack): bank statements in, a clear month out
- [Pension planner](https://github.com/theideaengine/pension): German and UK state pension, and the gap to the income you want
- [Picture Studio](https://github.com/theideaengine/picture-studio): pictures and video on your own graphics card, on top of ComfyUI

How the apps were built: [theideaengine.net/blog](https://theideaengine.net/blog/)
