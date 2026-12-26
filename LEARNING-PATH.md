# Trading School: the study path

The map behind the in-app **Trading School** (`/learn`). The app is the practice environment; this
document says why the lessons are in this order.

**Not financial advice.** This is education. Nothing in the app or in these notes is a recommendation to
buy or sell anything. Most people who trade actively lose money.

## Who this is for

Someone who trades on their own account, wants to improve with feedback instead of guessing, and has the
tools of this app at hand: scanner, signals, setups, backtester, trade plan with alerts, a journal with
expectancy, a risk calculator.

## The ideas the path stands on

1. **Screen time does not build skill, feedback loops do** (Steenbarger, *Enhancing Trader Performance*):
   plan, act, review, refine, on specific weaknesses.
2. **Master a small set of named plays** (Bellafiore, *The PlayBook*): archive your best trades, trade those
   bigger, cut the rest.
3. **Think in R-multiples and expectancy, not profit and loss** (Van Tharp). Expectancy = (win% x average
   win in R) - (loss% x average loss in R). Win rate alone means little.
4. **Grade process, not outcome.** A red day of rule-following trades is a good learning day; a green
   off-plan day is the warning sign.
5. **Accept that outcomes are probabilistic** (Douglas) before working on "discipline".
6. **One improvement goal per month, graded daily.**
7. **Tag mistakes and price them.** Add up the cost per tag each month; the most expensive tag becomes the
   next month's goal.
8. **MFE and MAE are the objective exit coach.** The capture ratio (realised result divided by the best
   available result) is one number for exit skill.
9. **Respect the base rates.** Broker risk disclosures show roughly three in four retail CFD accounts losing
   money, and academic studies find that most day traders lose. The guardrails (1% risk, hard stops, a
   journal) are the edge over that population.

## The course (in the app: `/learn`)

16 lessons in 4 modules. Each has a chart with live data, a quiz (70% to pass) and one drill. The order
matters: risk math comes first on purpose.

| # | Module | Lessons |
|---|--------|---------|
| 1 | The Frame and the Math | Thinking in Probabilities, R-Multiples and Expectancy, Position Sizing and CFD Leverage, Stops: Structure and ATR |
| 2 | Reading the Chart | Candles That Matter, Support and Resistance as Zones, Trend Structure, Volume and RVOL |
| 3 | The Playbook | The Indicator Minimum Set, Pullback to the 20-EMA, Opening Range Breakout, Base Breakout and 52-Week-High Momentum |
| 4 | The Improvement Loop | Exits, MFE and MAE, The Mistake Taxonomy, Daily Report Card and Weekly Review, Capstone: Build Your Playbook |

A suggested pace is two lessons with their drills per week, so the course takes about eight weeks.

## A routine to go with it

| When | What | Where in the app |
|------|------|------------------|
| Before the market opens, 10 min | Market regime and breadth, scanner, movers | `/market`, `/scanner`, `/in-play` |
| Before any entry | Is it one of your named plays? Write the trigger, the stop, the size (1% risk) and a target of 2R or more | `/plan`, `/risk`, `/setups` |
| After the close, 5 to 10 min | Journal: mistake tags (on winners too), a process grade | `/journal` |
| Weekly, 30 min | Review the week against your rules; change at most one rule | `/journal`, `/performance` |
| Weekly, 2 x 30 min | One lesson and its drill, with the market closed | `/learn` |
| Monthly, 45 min | Cost per mistake tag; the worst tag becomes next month's goal | `/journal`, `/backtest` |

With fewer than about 15 trades in a period, stretch the review window: small samples grade patience, not
statistics.

## The mistake taxonomy

Tag trades from this list, word for word:

- Entry: `FOMO Entry`, `No Plan`, `Not in Playbook`, `Oversized`, `Bad R:R`
- Management: `Moved Stop`, `No Stop`
- Exit: `Early Exit`, `Late Exit / Gave Back`
- Psychological: `Revenge Trade`, `Overtraded`
- Discipline: `Wrong Hours`, `Hit Daily Limit`

The blow-up cascade to watch for is revenge trade, then oversized, then moved stop, then daily limit. Break
the first link: after any stop-out, no re-entry in the same name for 30 minutes.

## What the app does at each stage

- **Find:** Scanner (relative volume), In Play (catalysts), Setups (named patterns), ORB scan.
- **Plan:** Trade Plan (if-then rules and entry alerts), Risk calculator (1% sizing).
- **Execute:** alerts tell you when the plan triggers. The app never places orders.
- **Record:** the Journal rebuilds round trips first in, first out, with expectancy and profit factor.
- **Review:** an optional AI coach reviews a closed trade (needs the local AI to be switched on). It looks at
  the process, never at a live position.
- **Learn:** lessons, quizzes and drills, with progress saved.
