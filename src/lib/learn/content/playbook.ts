import type { LearnModule } from "../types";

/* Module 3 — The Playbook. Bellafiore's core method: trade a small set of
 * NAMED setups you know cold, and map them 1:1 to this app's detectors
 * (pullback-to-20EMA, ORB, base breakout / 52w-high, failure tests). Each
 * setup lesson follows the same skeleton: context required → entry trigger →
 * stop logic → target logic → invalidation/failure modes. */

export const playbookModule: LearnModule = {
  key: "playbook",
  title: "The Playbook",
  tagline:
    "A small set of named setups, each with context, trigger, stop, target and failure modes — mapped to the app's own detectors.",
  lessons: [
    {
      slug: "indicator-minimum-set",
      title: "The Indicator Minimum Set",
      summary:
        "20/50/200 EMA as the trend filter, RSI for divergence and extremes, MACD optional, ATR for stops. Everything else is decoration.",
      minutes: 7,
      sections: [
        {
          heading: "Indicators answer questions — pick the questions first",
          paragraphs: [
            "Every indicator is a transformation of price and volume you can already see. The minimum set covers four questions: Which way is the tide? (moving averages) — Is momentum confirming or diverging? (RSI) — Is a slower shift underway? (MACD, optional) — How far is normal noise? (ATR, covered in the stops lesson).",
            "Adding a fifth indicator rarely adds a fifth question — it adds a second, conflicting answer to a question you already asked.",
          ],
        },
        {
          heading: "The moving-average stack",
          paragraphs: [
            "20-EMA: the momentum line — strong trends pull back to it again and again, which is why it anchors the pullback setup. 50-DMA: the swing trend — position traders defend it. 200-DMA: the regime line — bull market business happens above it, and the golden/death cross (50 crossing the 200) marks regime turns, late but durable.",
            "The stack in order (price > 20 > 50 > 200, all rising) is the one-glance health check the Signals page computes for you.",
          ],
        },
        {
          heading: "RSI without the myths",
          paragraphs: [
            "RSI above 70 does NOT mean sell — in strong uptrends RSI lives above 70 for weeks; 'overbought' is what strength looks like. The two readings that actually carry signal:",
          ],
          bullets: [
            "Divergence: price makes a new high, RSI makes a lower high — momentum thinning, tighten risk.",
            "The 40–50 floor: in healthy uptrends, RSI pullbacks bottom in the 40s. A dump through 40 says the character changed.",
            "Extremes as timing, with structure: RSI crossing back UP through 30 at a support zone is the oversold-reversal trigger your Setups detector flags.",
          ],
          callout: {
            kind: "warning",
            text: "Selling longs purely because RSI hit 70 systematically exits the best trades early — the exact opposite of letting winners run.",
          },
        },
        {
          heading: "MACD, if you keep it",
          paragraphs: [
            "MACD is two EMAs and their difference — a smoothed trend-momentum gauge. Its useful read on the daily: histogram shrinking toward zero while price grinds higher says the move is decelerating (same family as RSI divergence). If you find yourself checking MACD and RSI for the same answer, drop one.",
          ],
        },
      ],
      chart: {
        ticker: "AAPL",
        period: "1y",
        overlays: ["ema20", "sma50", "sma200"],
        pane: "rsi",
        caption:
          "AAPL daily with the full minimum set. Check: when the stack is in order, where do pullbacks bottom on RSI? When price made new highs, did RSI confirm or diverge?",
      },
      takeaways: [
        "Four questions: tide (MAs), momentum (RSI), slow shift (MACD), noise distance (ATR).",
        "20-EMA = momentum anchor; 50-DMA = swing trend; 200-DMA = regime.",
        "RSI >70 in an uptrend is strength, not a sell signal — divergence and the 40–50 floor are the real reads.",
        "RSI crossing back up through 30 AT structure = the oversold-reversal trigger.",
        "Two indicators answering the same question = delete one.",
      ],
      quiz: [
        {
          q: "RSI has been above 70 for three weeks while the stock grinds higher in a stacked uptrend. The lesson's read?",
          options: [
            "Sell — overbought means reversal",
            "That's what strength looks like; RSI camps above 70 in strong trends",
            "RSI is broken",
            "Short with a tight stop",
          ],
          answer: 1,
          explain:
            "'Overbought' is a description of strength, not a countdown to reversal. Mechanical RSI-70 selling exits the best trends earliest.",
        },
        {
          q: "Price prints a new 52-week high; RSI prints a LOWER high than at the prior peak. This is…",
          options: [
            "Bullish confirmation",
            "Bearish divergence — momentum thinning; tighten risk",
            "A buy trigger",
            "Meaningless",
          ],
          answer: 1,
          explain:
            "Divergence doesn't time the top, but it says the move's engine is weakening — the moment to tighten stops, not add.",
        },
        {
          q: "Which average anchors the classic momentum pullback entry?",
          options: ["200-DMA", "20-EMA", "5-EMA", "The VWAP from last Tuesday"],
          answer: 1,
          explain:
            "Strong trends repeatedly pull back to the rising 20-EMA — which is exactly the zone the Setups detector's pullback flag watches.",
        },
        {
          q: "In a healthy uptrend, RSI pullbacks typically bottom where?",
          options: ["Near 10", "In the 40–50 zone", "At exactly 30", "At 70"],
          answer: 1,
          explain:
            "The 40–50 floor is the uptrend's signature. A flush straight through 40 is a character change worth respecting.",
        },
      ],
      appLinks: [
        { label: "Signals — the stack, computed", path: "/signals" },
        { label: "Setups — RSI reversal detector", path: "/setups" },
      ],
      drill:
        "Open three watchlist names on Charts with 20/50/200 + RSI. For each, answer the four questions out loud: tide, momentum, shift, noise. Under a minute per chart — that's the whole point of the minimum set.",
    },
    {
      slug: "pullback-to-20ema",
      title: "Setup: Pullback to the 20-EMA",
      summary:
        "The bread-and-butter trend-continuation entry: a strong stock resting back to its rising 20-EMA, bought on the turn back up — never falling into it.",
      minutes: 7,
      sections: [
        {
          heading: "Context required",
          paragraphs: [
            "This setup ONLY exists in an intact uptrend: price above a rising 50-DMA, 50 above 200, structure of higher highs and higher lows unbroken. The pullback itself must look like the healthy kind from the trend lesson — shrinking volume, orderly candles, prior higher low intact.",
            "The Setups detector flags exactly this: uptrend + price within ~2% of the rising 20-EMA. The flag is the START of the work, not the trade.",
          ],
        },
        {
          heading: "Entry trigger — buy the turn, not the touch",
          paragraphs: [
            "Touching the 20-EMA is not the trigger; falling knives touch averages all the way down. The trigger is evidence the pullback is ENDING: a reversal candle at the zone (hammer, engulfing), the first close back above the prior day's high, or an intraday push through the down-sloping micro-trendline of the pullback.",
            "Patient version: enter on the close-above-prior-high. Aggressive version: enter on the reversal candle at the zone with a tighter stop. Both are fine — the version you choose must be written in the plan BEFORE the day it triggers.",
          ],
        },
        {
          heading: "Stop and target",
          paragraphs: [
            "Stop: below the pullback's swing low, buffered by ~0.5× ATR — that's premise failure (the higher low broke). Target geometry: first objective at the prior high (the move that started the pullback usually gets retested), runner toward a measured move or trailed behind structure. The entry-to-stop distance defines R; the prior-high distance must offer at least 2R or the trade is skipped.",
          ],
          callout: {
            kind: "tip",
            text: "Write it as an if-then in the Trade Plan page: IF reversal candle at the 20-EMA zone with stop X and 2R+ to the prior high, THEN size at 1% and set the entry alert.",
          },
        },
        {
          heading: "Failure modes",
          paragraphs: [
            "The setup fails honestly when the swing low breaks — that's the −1R you signed for. The expensive failures are self-inflicted: buying the touch with no turn (catching the knife), buying when the 'pullback' has already broken structure (it's a downtrend now), and buying the third tag of the 20-EMA in a tired trend where each bounce got weaker — by the third visit, the average everyone watched is the average everyone sells.",
          ],
        },
      ],
      chart: {
        ticker: "MSFT",
        period: "6mo",
        overlays: ["ema20", "sma50"],
        caption:
          "MSFT daily. Find each tag of the rising 20-EMA: which had shrinking pullback volume and a clean reversal trigger, and which were just price slicing through a tired average?",
      },
      takeaways: [
        "Context: intact uptrend (stacked, rising MAs; higher lows unbroken) — no context, no setup.",
        "Trigger: the TURN (reversal candle / close above prior high), never the touch.",
        "Stop below the pullback swing low + ATR buffer; need 2R+ to the prior high or skip.",
        "Honest failure = swing low breaks for −1R. Expensive failures = no-trigger entries and third-tag tired trends.",
      ],
      quiz: [
        {
          q: "Price is falling hard and touches the 20-EMA. Per the setup, what do you do?",
          options: [
            "Buy the touch — that's the setup",
            "Wait for a turn trigger: a reversal candle or the first close above the prior day's high",
            "Short the bounce",
            "Buy half now, half lower",
          ],
          answer: 1,
          explain:
            "The touch only marks the zone. Without evidence the pullback is ending, you're catching a knife at an arbitrary average.",
        },
        {
          q: "Where does this setup's stop belong?",
          options: [
            "1% below entry, always",
            "Below the pullback's swing low, buffered by ~0.5× ATR",
            "At the 200-DMA",
            "No stop — it's a strong stock",
          ],
          answer: 1,
          explain:
            "The premise is 'the higher low holds'. Below that low (plus noise buffer) is where the premise has failed — anywhere closer is a noise stop.",
        },
        {
          q: "The pullback came on EXPANDING volume and broke the prior higher low yesterday. Today price touches the 20-EMA and prints a hammer. Trade?",
          options: [
            "Yes — hammer at the 20-EMA is the trigger",
            "No — context died first: structure broke, so there is no pullback setup to trigger",
            "Yes, but half size",
            "Only if RSI is below 30",
          ],
          answer: 1,
          explain:
            "Trigger without context is noise. A broken higher low on expanding volume means this is a reversal, and the 'dip' is a downtrend's first bounce.",
        },
        {
          q: "Entry 80, stop 76, prior high 86. Take it?",
          options: [
            "Yes — it's a valid pullback",
            "No — 4 points of risk for 6 points to target is 1.5R; the setup demands 2R+ to the first objective",
            "Yes, with double size",
            "Only on a Monday",
          ],
          answer: 1,
          explain:
            "Geometry is part of the setup. At 1.5R-to-target, even a decent win rate bleeds out — widen the entry patience or skip.",
        },
      ],
      appLinks: [
        { label: "Setups — the pullback detector", path: "/setups" },
        { label: "Trade Plan — write the if-then", path: "/plan" },
        { label: "Backtest — validate it on history", path: "/backtest" },
      ],
      drill:
        "Take today's pullback flags from Setups. For each: context intact? trigger present or pending? stop level? 2R available? Write the full if-then into Trade Plan for the best ONE and let the entry alert do the watching.",
    },
    {
      slug: "orb-news-momentum",
      title: "Setup: Opening Range Breakout",
      summary:
        "The day-trading structure for in-play stocks: let the first 5–30 minutes define the range, then trade the volume-backed break — long or short.",
      minutes: 7,
      sections: [
        {
          heading: "Context required: in play, or nothing",
          paragraphs: [
            "ORB has no edge on a random quiet stock. The precondition is the in-play profile from the volume lesson: a fresh catalyst (earnings, guidance, news) plus RVOL well above 2 from the open. On those names, the open is a genuine price-discovery auction — the opening range is the market's first answer to 'what is this news worth?'.",
            "Your ORB Scan page exists for exactly this filter: gappers with RVOL, ranked.",
          ],
        },
        {
          heading: "The structure",
          paragraphs: [
            "Mark the high and low of the opening range — 5, 15 or 30 minutes (pick ONE and keep it; 15 is the common middle, and the ORB Scan page uses 30). The break: a 5-minute CLOSE beyond the range on expanding volume, not a tick through it. Direction is symmetric — a break down from a gap-up open is the failed-gap short, often the cleaner trade.",
            "Entry on the break-close (or its immediate retest — the calmer fill). Stop: the other side of a halved range for tight risk, or the range midpoint as the compromise most ORB traders settle on. Initial target 1× the range height, then trail.",
          ],
        },
        {
          heading: "Failure modes — where the money actually leaks",
          paragraphs: ["Three repeat offenders show up in every ORB journal:"],
          bullets: [
            "The fake-break: first tick beyond the range reverses instantly — solved by requiring the candle CLOSE, not the touch.",
            "Chop-day churn: low-RVOL day, range breaks both ways, two stops paid — solved by the in-play precondition, no exceptions.",
            "Mid-range re-entry: stopped out, then re-entering inside the range 'because it still looks strong' — that's a revenge trade wearing an ORB costume.",
          ],
          callout: {
            kind: "warning",
            text: "ORB on CFDs compounds fast: spread is widest exactly at the open, and a 15-minute-range stop can be tight. Size from the REAL stop distance including spread, and let the first 5 minutes' spread madness settle before judging the range.",
          },
        },
        {
          heading: "One structure, one decision",
          paragraphs: [
            "ORB's gift is that it removes opinion: the range is observable, the break is observable, the volume is observable. The entire discretionary load collapses into one pre-market decision — IS this stock genuinely in play? Spend your judgment there, then let the structure trade itself.",
          ],
        },
      ],
      chart: {
        ticker: "PLTR",
        period: "6mo",
        caption:
          "PLTR daily — a serial gapper. Each large gap candle here contained an intraday opening-range auction; the ORB Scan page shows you those ranges live on the day.",
      },
      takeaways: [
        "Precondition: catalyst + RVOL >2. No in-play profile, no ORB — chop days pay double stops.",
        "Pick one range and keep it (the ORB Scan uses 30 minutes); the trigger is a 5-minute CLOSE beyond it on volume.",
        "Stop at range-mid (or half-range); first target 1× range height; the break works both directions.",
        "Fake-breaks die to the close-requirement; re-entries inside the range are revenge trades.",
        "On CFDs: size from the real stop including spread; ignore the first minutes' spread chaos.",
      ],
      quiz: [
        {
          q: "What is the non-negotiable precondition for an ORB trade?",
          options: [
            "A gap of at least 10%",
            "The stock is genuinely in play: fresh catalyst + RVOL well above 2",
            "RSI above 50",
            "A green pre-market",
          ],
          answer: 1,
          explain:
            "ORB's edge comes from the open being a real price-discovery auction. Without catalyst + volume, the range break is noise and chop eats both directions.",
        },
        {
          q: "Price ticks one cent above the 15-minute range high and instantly drops back. Per the setup, did the breakout trigger?",
          options: [
            "Yes — it traded above the range",
            "No — the trigger is a 5-minute CLOSE beyond the range on expanding volume",
            "Yes, short it now",
            "Only if the spread was tight",
          ],
          answer: 1,
          explain:
            "The close-requirement is the fake-break filter. Touch-triggers systematically buy the wick-out highs.",
        },
        {
          q: "A stock gaps UP on earnings, then breaks DOWN through its opening range low on heavy volume. The play is…",
          options: [
            "Ignore — ORB is long-only",
            "The failed-gap short — direction is symmetric and the trapped-longs fuel often makes it the cleaner trade",
            "Buy the dip",
            "Wait for tomorrow",
          ],
          answer: 1,
          explain:
            "A gap that breaks its range low traps everyone who bought the open. Their forced exits are the move's fuel.",
        },
        {
          q: "You took the ORB long, got stopped, and the stock now sits mid-range 'looking strong'. Re-enter?",
          options: [
            "Yes — conviction matters",
            "No — mid-range has no structure edge; that re-entry is a revenge trade in an ORB costume",
            "Yes, at double size to recover",
            "Flip short instead",
          ],
          answer: 1,
          explain:
            "The setup's edge lives at the range boundaries with volume. Inside the range there is no setup — only the urge to win the money back.",
        },
      ],
      appLinks: [
        { label: "ORB Scan — ranges + RVOL live", path: "/orb" },
        { label: "In Play — the catalyst filter", path: "/in-play" },
        { label: "Scanner — RVOL per stock", path: "/scanner" },
      ],
      drill:
        "Next market open: pick the single best ORB Scan candidate pre-market, write range/trigger/stop/target as an if-then — then follow the first hour WITHOUT trading it. Score afterwards: did the structure play out, and would the rules have kept you out of the fake moves?",
    },
    {
      slug: "breakout-52w-momentum",
      title: "Setup: Base Breakout & 52-Week-High Momentum",
      summary:
        "Strength begets strength: buying quiet bases as they resolve upward near 52-week highs — plus the failure-test reversal when a break traps the crowd.",
      minutes: 7,
      sections: [
        {
          heading: "Why buying highs works (when it does)",
          paragraphs: [
            "Near the 52-week high there is no overhead supply — nobody is underwater waiting to 'get out flat', so rallies travel on less fuel. Decades of momentum research and every O'Neil-style growth method rest on this: leaders making new highs keep leading more often than chance. Psychologically it stays hard, which is partly why the edge persists — buying highs feels expensive every single time.",
            "Your Setups detector flags both halves: 'within 2% of the 52-week high' (relative strength) and 'base breakout on volume' (the trigger).",
          ],
        },
        {
          heading: "The base is the setup",
          paragraphs: [
            "A tradeable base is a TIGHT, QUIET range (weeks, not days) after an advance — volatility contracting, volume drying up, dips getting shallower. The breakout candle should be obvious: a decisive close above the range high on 1.3×+ average volume (the detector's threshold).",
            "Sloppy, wide-and-loose ranges that break out are far less reliable — the tightness IS the information, because it shows supply has finished.",
          ],
        },
        {
          heading: "Entry, stop, target",
          paragraphs: [
            "Entry on the breakout close, or on the first retest of the range high from above (role reversal — calmer, and you've seen the answer). Stop: back inside the base below the breakout level minus an ATR buffer — a real breakout should NOT return deep into the range. Targets: measured move (range height projected up) for the first scale, then trail behind structure; winners from quiet bases tend to trend, so the runner earns the patience.",
          ],
          callout: {
            kind: "tip",
            text: "Breakout day checklist: range tight? volume ≥1.3× average? market regime supportive (check the Market page)? A-grade needs all three.",
          },
        },
        {
          heading: "The failure test — same level, reverse trade",
          paragraphs: [
            "When price pokes above the range high and CLOSES back inside on volume, every chaser is trapped — and their exits fuel the reversal. That failure test (Grimes' name for it) is the mirror setup: short against the failed high (or exit longs fast), stop just above the wick. Its cousin is the oversold-reversal flag your detector raises when RSI crosses back up through 30 at support: a failed breakDOWN.",
            "One level, two trades: acceptance beyond it = breakout; rejection back through it = failure test. What you must NOT do is hold a breakout entry through a failure close 'hoping' — that candle IS the invalidation.",
          ],
        },
      ],
      chart: {
        ticker: "META",
        period: "1y",
        overlays: ["sma50"],
        pane: "macd",
        caption:
          "META daily. Find the tight multi-week ranges and how they resolved — and check the MACD histogram: decelerating into a range (shrinking bars) then expanding on the break is the healthy sequence.",
      },
      takeaways: [
        "No overhead supply near 52-week highs — strength begets strength, and it never stops feeling expensive.",
        "The base must be tight and quiet; the tightness is the information.",
        "Trigger: decisive close above the range on ≥1.3× volume; stop back inside the base; measured move first, trail the runner.",
        "A poke above that closes back inside = failure test — invalidation for longs, a setup for shorts.",
      ],
      quiz: [
        {
          q: "Why do stocks near 52-week highs rally on less fuel?",
          options: [
            "Market makers support them",
            "No overhead supply — nobody is underwater waiting to sell at break-even",
            "Index funds must buy them",
            "They don't — highs always reverse",
          ],
          answer: 1,
          explain:
            "Overhead supply (trapped holders selling into rallies) is what caps recovering stocks. At new highs that anchor doesn't exist.",
        },
        {
          q: "Which base is the higher-quality breakout candidate?",
          options: [
            "A wide, violent 25% range over two weeks",
            "A tight, quiet multi-week range with shrinking volume and shallowing dips",
            "No base — straight vertical moves",
            "Any range, as long as the stock is famous",
          ],
          answer: 1,
          explain:
            "Contracting volatility and drying volume show supply finishing. Wide-and-loose ranges show an unresolved fight — their breaks fail more.",
        },
        {
          q: "Price breaks above a 6-week base intraday but CLOSES back inside the range on heavy volume. You're long from the break. What is that candle?",
          options: [
            "A retest — add to the position",
            "The invalidation: a failure test that traps chasers; exit, don't hope",
            "Noise — hold for the measured move",
            "A reason to widen the stop",
          ],
          answer: 1,
          explain:
            "Acceptance failed. The failure-test close back inside the range is the breakout's premise dying — and the start of the mirror trade.",
        },
        {
          q: "Where does the measured-move first target come from?",
          options: [
            "Twice the entry price",
            "The height of the base projected upward from the breakout level",
            "The analyst consensus target",
            "1% above entry",
          ],
          answer: 1,
          explain:
            "Range height projected from the break is the standard first objective; the runner then trails behind structure since base-breakout winners tend to trend.",
        },
      ],
      appLinks: [
        { label: "Setups — breakout + 52w-high flags", path: "/setups" },
        { label: "Rel. Strength — find the leaders", path: "/relative-strength" },
        { label: "Market — regime check first", path: "/market" },
      ],
      drill:
        "Filter Setups for base-breakout and 52w-high flags. Grade each candidate's BASE only (tight/quiet vs wide/loose) before looking at anything else — write the grade down, then watch which grade's breakouts hold over the next week.",
    },
  ],
};
