import type { LearnModule } from "../types";

/* Module 2 — Reading the Chart. The Adam Grimes-style refresher: candles in
 * context, S/R as zones, trend structure, volume/RVOL. Aimed at a rusty
 * intermediate, not a beginner — context over pattern-naming throughout. */

export const chartModule: LearnModule = {
  key: "chart",
  title: "Reading the Chart",
  tagline:
    "The refresher canon: candles in context, zones not lines, trend structure, and the volume that tells you a stock is in play.",
  lessons: [
    {
      slug: "candles-that-matter",
      title: "Candles That Matter",
      summary:
        "A candle is a record of who won the session. Only a handful of patterns carry signal, and none of them mean anything without location.",
      minutes: 6,
      sections: [
        {
          heading: "What one candle records",
          paragraphs: [
            "Open-to-close (the body) is conviction: who controlled the session and how decisively. The wicks are rejection: prices the market visited and refused to keep. A long lower wick at support says sellers pushed and were absorbed; the same wick in the middle of nowhere says almost nothing.",
            "That distinction — the SAME candle meaning different things in different places — is the whole game. Candle patterns are not signals; they are evidence about the fight at a level.",
          ],
        },
        {
          heading: "The short list worth knowing",
          paragraphs: [
            "Of the dozens of named patterns, roughly ten matter, and they compress into three families:",
          ],
          bullets: [
            "Rejection: hammer / shooting star — a long wick showing one side's push failed at a level.",
            "Engulfing: the current body fully covers the prior body — a session-scale control flip.",
            "Indecision: doji / spinning tops — tiny body, both sides canceled out; only interesting after a strong run or at a level.",
          ],
        },
        {
          heading: "Location is the signal",
          paragraphs: [
            "A bullish engulfing candle at a tested support zone, after a controlled pullback, in an uptrend — that stacks evidence. The identical candle floating mid-range adds nothing. Before reading any candle, answer: at what LEVEL did this print, and in which TREND?",
            "This is why pattern-scanning tools disappoint: they find shapes, not context. Your edge as a discretionary trader is exactly the context the scanner can't see.",
          ],
          callout: {
            kind: "tip",
            text: "Read candles right-to-left: first the trend, then the level, THEN the candle. If you start with the candle you'll find whatever you want to find.",
          },
        },
        {
          heading: "Timeframes change the story",
          paragraphs: [
            "Every daily candle contains an entire intraday session. A scary daily wick can be one bad lunch-hour flush that intraday buyers fully reclaimed — which is bullish, not bearish. When a daily candle matters to your position, look one timeframe down to see HOW it was built.",
          ],
        },
      ],
      chart: {
        ticker: "AMD",
        period: "6mo",
        caption:
          "AMD daily. Practice the read: find the biggest-bodied candles and the longest wicks, then check what LEVEL each printed at — the same shapes appear at meaningful and meaningless places.",
      },
      takeaways: [
        "Body = conviction, wicks = rejection.",
        "Three families carry the signal: rejection, engulfing, indecision.",
        "No candle means anything without a level and a trend behind it.",
        "Read right-to-left: trend → level → candle.",
        "Drop a timeframe to see how an important candle was built.",
      ],
      quiz: [
        {
          q: "A hammer (long lower wick) prints in the dead middle of a three-month range. What does it tell you?",
          options: [
            "Strong buy signal — hammers are bullish",
            "Very little — rejection candles only carry signal at meaningful levels",
            "It guarantees a bottom",
            "It is bearish in mid-range",
          ],
          answer: 1,
          explain:
            "The wick shows sellers were absorbed — but absorbed defending WHAT? Without a level, it's noise. Location first, candle second.",
        },
        {
          q: "What does the body of a candle represent?",
          options: [
            "The day's full range",
            "Open-to-close — who controlled the session and how decisively",
            "The volume traded",
            "The bid-ask spread",
          ],
          answer: 1,
          explain:
            "Body = conviction (open to close). The full range including wicks shows where the fight traveled; the body shows who won it.",
        },
        {
          q: "A bullish engulfing candle is most meaningful when it prints…",
          options: [
            "Anywhere — it always signals reversal",
            "At a tested support zone after a controlled pullback in an uptrend",
            "At all-time highs on low volume",
            "On a Friday",
          ],
          answer: 1,
          explain:
            "Stacked evidence: trend (up), location (support), behavior (pullback), then the control-flip candle. Each layer multiplies the signal; the candle alone is the weakest layer.",
        },
        {
          q: "A daily candle on your position closes with an ugly long upper wick. Best next step?",
          options: [
            "Sell immediately — wicks are bearish",
            "Check the intraday session to see how the wick was built before judging it",
            "Ignore all wicks",
            "Double the position",
          ],
          answer: 1,
          explain:
            "A daily wick can be one news spike instantly faded, or systematic selling into every rally — opposite stories, same daily candle. Drop down a timeframe.",
        },
      ],
      appLinks: [{ label: "Charts — practice the read", path: "/charts" }],
      drill:
        "On the Charts page, pick one watchlist name and find three rejection candles in the last six months. For each, write one line: what level was being fought over — and what happened in the following five sessions?",
    },
    {
      slug: "support-resistance-zones",
      title: "Support & Resistance as Zones",
      summary:
        "Levels are areas where past business was done — zones, not lines. Fewer, better levels beat a chart full of stripes.",
      minutes: 6,
      sections: [
        {
          heading: "Why levels exist at all",
          paragraphs: [
            "Support and resistance work because of memory and unfinished business: trapped longs waiting to 'get out flat' at their entry, shorts defending a level that made them money, and resting orders clustered at obvious prices. None of those actors care about a line to the cent — they act in an AREA.",
            "Treat every level as a zone a half-ATR or so thick. Entries, stops and 'did it break?' judgments all change once you stop expecting cent-perfect respect.",
          ],
        },
        {
          heading: "The levels worth drawing",
          paragraphs: ["Quality over quantity — the chart should have 3–5 levels, not 15:"],
          bullets: [
            "Prior swing highs/lows that produced REAL reactions (multiple sessions, visible reversals).",
            "The high/low of large-volume sessions — that's where the business was done.",
            "Gap edges: the top and bottom of unfilled gaps act as future reaction areas.",
            "Round numbers on widely-watched names (100, 150, 200) — self-fulfilling order clusters.",
            "The 52-week high/low — the most-watched levels in every scanner on earth.",
          ],
        },
        {
          heading: "Role reversal: the cleanest tell",
          paragraphs: [
            "Broken resistance becoming support (and vice versa) is the most reliable S/R behavior. The retest of a broken level is the highest-information moment on the chart: holders confirm the breakout was real, or the failure traps everyone who chased.",
            "This is also why 'buy the breakout retest' is a calmer entry than buying the break itself — the same level, but with the answer already showing.",
          ],
          callout: {
            kind: "tip",
            text: "A level's importance is proportional to how visible it is. If your level needs explaining, the market isn't defending it.",
          },
        },
        {
          heading: "When a level actually breaks",
          paragraphs: [
            "A close beyond the zone — not a wick through it — on above-average volume is the working definition of a break. Intrabar pokes through a level that close back inside are failures, not breaks, and often mark the START of the move in the opposite direction (the failure-test pattern, which reappears in the playbook module).",
          ],
        },
      ],
      chart: {
        ticker: "SPY",
        period: "1y",
        caption:
          "SPY daily. Find the 3–4 zones that produced repeated reactions over the year — note how often a broken zone flips role and gets retested from the other side.",
      },
      takeaways: [
        "Levels are zones (~half an ATR thick), not lines.",
        "Draw few, obvious levels: real swing reactions, high-volume session extremes, gap edges, round numbers, 52w high/low.",
        "Role reversal + retest is the highest-information S/R behavior.",
        "A break = a CLOSE beyond the zone on volume; a wick through that closes back is a failure, and tradeable in reverse.",
      ],
      quiz: [
        {
          q: "Why do support levels work as zones rather than exact prices?",
          options: [
            "Because charts are imprecise",
            "Because the actors defending them (trapped traders, resting orders) act around areas, not cents",
            "They don't — levels are exact",
            "Because of exchange rounding rules",
          ],
          answer: 1,
          explain:
            "Memory and unfinished business cluster in areas. Expecting cent-perfect respect produces stops that die to noise and 'failed' levels that actually held.",
        },
        {
          q: "Price wicks below a support zone intraday but closes back inside it. This is…",
          options: [
            "A confirmed breakdown — exit everything",
            "A failure test — often the start of a move UP, having trapped the breakdown sellers",
            "Meaningless",
            "A signal to short",
          ],
          answer: 1,
          explain:
            "A poke-through that closes back inside traps everyone who sold the 'break'. Their covering is fuel — that's the failure-test setup.",
        },
        {
          q: "What is the cleanest confirmation that broken resistance has become support?",
          options: [
            "Time passing",
            "A successful retest of the level from above",
            "An analyst upgrade",
            "RSI crossing 50",
          ],
          answer: 1,
          explain:
            "The retest is the question 'was that breakout real?' being answered with actual order flow. It's also the calmer entry than chasing the break.",
        },
        {
          q: "Your chart has 14 horizontal lines on it. What does the lesson say?",
          options: [
            "Good — more levels, more protection",
            "Keep 3–5 that produced real reactions; a striped chart means none of them are levels",
            "Add the moving averages too",
            "Lines should be diagonal",
          ],
          answer: 1,
          explain:
            "A level's power comes from being visible to everyone. If everything is a level, nothing is.",
        },
      ],
      appLinks: [{ label: "Charts — draw the zones", path: "/charts" }],
      drill:
        "Pick your largest open position. Draw its 3 most defensible zones (and delete every other line). Mark where price is relative to them — above, below, or inside a zone — and write what each scenario tomorrow would mean.",
    },
    {
      slug: "trend-structure",
      title: "Trend Structure",
      summary:
        "Higher highs and higher lows are the trend; moving averages only summarize them. Pullback vs reversal is THE distinction momentum trading lives on.",
      minutes: 7,
      sections: [
        {
          heading: "Structure first, indicators second",
          paragraphs: [
            "An uptrend is a sequence of higher highs and higher lows — that is the definition, visible with no indicator at all. The 20/50/200-day averages stacked in order (price > 20 > 50 > 200, all rising) merely summarize that structure at three speeds.",
            "When structure and the averages disagree — price making lower highs while still 'above the 200' — structure is telling the truth earlier.",
          ],
        },
        {
          heading: "Pullback or reversal?",
          paragraphs: [
            "Every trend breathes. The skill is distinguishing a pullback (a pause that refreshes) from a reversal (the trend ending). The evidence that says PULLBACK:",
          ],
          bullets: [
            "Declining volume on the move down — sellers are absent, not aggressive.",
            "Holds above the prior higher low — structure intact.",
            "Orderly, overlapping small candles rather than expanding red bodies.",
            "Finds support at a natural zone: the 20-EMA area, a prior breakout level, a gap edge.",
          ],
        },
        {
          heading: "The reversal tells",
          paragraphs: [
            "A reversal announces itself: the prior higher low BREAKS on a closing basis, downside volume expands, and the bounce that follows fails at a LOWER high. One of these is a warning; the sequence — broken low, weak bounce, lower high — is the trend change confirmed.",
            "Momentum entries live entirely on this distinction: buying pullbacks in intact structure is the playbook; buying 'dips' through broken structure is catching knives with extra steps.",
          ],
          callout: {
            kind: "tip",
            text: "The Signals page checks daily AND weekly alignment for exactly this reason — a daily pullback inside an intact weekly uptrend is the highest-quality dip there is.",
          },
        },
        {
          heading: "Multiple timeframes, one rule",
          paragraphs: [
            "Trade in the direction of the timeframe ABOVE the one you execute on. Swing entries on the daily want a rising weekly; day trades on the 5-minute want a rising daily. Counter-trend trades against the higher timeframe are a different, harder sport with smaller targets — know which sport you're playing before entry.",
          ],
        },
      ],
      chart: {
        ticker: "NVDA",
        period: "1y",
        overlays: ["sma50", "sma200"],
        caption:
          "NVDA daily with the 50/200-DMA. Trace the higher highs and higher lows directly — then notice the averages just summarize what structure already showed, a few days later.",
      },
      takeaways: [
        "Trend = higher highs + higher lows; moving averages summarize, structure defines.",
        "Pullback evidence: shrinking volume, intact higher lows, orderly candles, support at a natural zone.",
        "Reversal sequence: higher low breaks (close), volume expands down, bounce fails at a lower high.",
        "Execute in the direction of the timeframe above yours.",
      ],
      quiz: [
        {
          q: "What defines an uptrend?",
          options: [
            "Price above the 200-day average",
            "A sequence of higher highs and higher lows",
            "Positive news flow",
            "RSI above 50",
          ],
          answer: 1,
          explain:
            "Structure IS the trend. Averages and indicators are summaries that lag the structure they're computed from.",
        },
        {
          q: "Which of these says 'pullback' rather than 'reversal'?",
          options: [
            "Volume expanding on every down day",
            "The prior higher low breaking on a close",
            "Declining volume, orderly candles, structure holding above the prior higher low",
            "The bounce failing at a lower high",
          ],
          answer: 2,
          explain:
            "Quiet, structure-respecting weakness = sellers absent = pullback. The other three options are the reversal sequence itself.",
        },
        {
          q: "Daily uptrend pulling back; weekly uptrend intact and rising. For a swing entry this is…",
          options: [
            "A conflict — stand aside",
            "The highest-quality dip: a lower-timeframe pause inside higher-timeframe strength",
            "A short setup",
            "Only tradeable with options",
          ],
          answer: 1,
          explain:
            "Lower-timeframe pullback + higher-timeframe trend = the alignment the Signals page's daily+weekly confluence check exists to find.",
        },
        {
          q: "Price breaks its higher low on a close, bounces weakly, then rolls over below the bounce high. What just happened?",
          options: [
            "A normal pullback",
            "The full reversal sequence — broken low, failed bounce, lower high — trend change confirmed",
            "A bear trap",
            "Nothing until the 200-day breaks",
          ],
          answer: 1,
          explain:
            "Any single tell is a warning; the sequence is the confirmation. Buying that 'dip' is buying a downtrend's first lower high.",
        },
      ],
      appLinks: [
        { label: "Signals — daily + weekly confluence", path: "/signals" },
        { label: "Rel. Strength — leaders hold trend best", path: "/relative-strength" },
      ],
      drill:
        "On Signals, find one name where daily and weekly agree and one where they conflict. On the chart, mark the most recent higher low of each — that's the line between pullback and reversal for both.",
    },
    {
      slug: "volume-rvol",
      title: "Volume & RVOL: Is It In Play?",
      summary:
        "Relative volume is the precondition for momentum edge: it tells you whether today's tape has institutional fuel or is just noise drifting.",
      minutes: 6,
      sections: [
        {
          heading: "Volume validates price",
          paragraphs: [
            "Price says what moved; volume says who showed up. A breakout on 3× average volume is institutions repositioning. The same breakout on half-volume is a handful of retail orders pushing through thin air — and thin-air moves retrace when real flow returns.",
            "The classic confirmations: breakouts want EXPANDING volume; healthy pullbacks want SHRINKING volume; capitulation lows often print climactic volume spikes with reversal candles.",
          ],
        },
        {
          heading: "RVOL: today's volume in context",
          paragraphs: [
            "Relative volume = today's volume pace versus the average for this time of day. The working thresholds used on professional momentum desks:",
          ],
          bullets: [
            "RVOL above 2 — the stock is 'in play': something real is happening, momentum setups have fuel.",
            "RVOL above 3 with a fresh catalyst — the day's A-grade candidates.",
            "RVOL below 1 — dead tape; momentum setups on these names fail at base rates. Skip.",
          ],
          callout: {
            kind: "tip",
            text: "The Scanner shows RVOL per stock and can filter by it. It divides today's volume so far by a full-day average, so the figure reads low early in the day. The discipline isn't finding high-RVOL names — it's refusing to trade momentum setups on low-RVOL ones.",
          },
        },
        {
          heading: "News + RVOL: the in-play precondition",
          paragraphs: [
            "Momentum edge concentrates in stocks with BOTH a fresh catalyst (earnings, guidance, FDA, contract) AND elevated RVOL. The catalyst supplies the reason; the RVOL proves institutions agree it matters. One without the other is a trap in each direction: news without volume means the market shrugged; volume without visible news means you're trading someone else's information.",
          ],
        },
        {
          heading: "Gaps, classified by what happens next",
          paragraphs: [
            "A gap up on a real catalyst with RVOL holding above the open's range tends to CONTINUE (gap-and-go). A gap up on a stale or thin story that immediately trades back into yesterday's range tends to FILL (gap-fade). The gap itself is neutral — the first 30–60 minutes of volume-backed acceptance or rejection classifies it for you.",
          ],
        },
      ],
      chart: {
        ticker: "TSLA",
        period: "6mo",
        caption:
          "TSLA daily with volume. Find the three biggest volume spikes: each marks a session where institutions repositioned — note how price treated those sessions' highs/lows afterwards.",
      },
      takeaways: [
        "Volume tells you whether a move has institutional fuel or is drifting on air.",
        "Breakouts want expanding volume; pullbacks want shrinking volume.",
        "RVOL >2 = in play; >3 + catalyst = A-grade; <1 = skip momentum setups entirely.",
        "Edge concentrates where catalyst AND RVOL agree.",
        "A gap is classified by its first hour: volume-backed acceptance continues, rejection back into range fills.",
      ],
      quiz: [
        {
          q: "A stock breaks out of a tight base on 0.6× average volume. The lesson's read?",
          options: [
            "Buy — breakouts are breakouts",
            "Thin-air move with no institutional fuel — high retrace risk, not an A-grade entry",
            "Short it immediately",
            "Volume is irrelevant to breakouts",
          ],
          answer: 1,
          explain:
            "A breakout's reliability scales with the volume behind it. Low-volume breaks routinely retrace when real flow returns.",
        },
        {
          q: "What RVOL marks a stock as 'in play' for momentum trading?",
          options: ["Above 0.5", "Above 1", "Above 2", "Above 10"],
          answer: 2,
          explain:
            "RVOL >2 is the desk-standard in-play threshold; >3 with a catalyst marks the day's best candidates; <1 means skip.",
        },
        {
          q: "A stock gaps up 6% on real earnings, holds above the opening range on heavy volume into the first hour. This profile is…",
          options: [
            "Gap-fade — all gaps fill",
            "Gap-and-go — volume-backed acceptance favors continuation",
            "Untradeable",
            "A short signal",
          ],
          answer: 1,
          explain:
            "Catalyst + RVOL + acceptance above the open's range = the continuation profile. Rejection back into yesterday's range would flip the read toward a fill.",
        },
        {
          q: "During a healthy pullback in an uptrend, volume should be…",
          options: [
            "Expanding — sellers taking profit",
            "Contracting — sellers are absent, not aggressive",
            "Irrelevant",
            "At record highs",
          ],
          answer: 1,
          explain:
            "Quiet pullbacks = supply drying up = the dip momentum buyers want. Expanding down-volume is distribution, a reversal tell.",
        },
      ],
      appLinks: [
        { label: "Scanner — RVOL per stock", path: "/scanner" },
        { label: "In Play — catalyst + volume feed", path: "/in-play" },
        { label: "ORB Scan — opening range + RVOL", path: "/orb" },
      ],
      drill:
        "Tomorrow pre-market, pick the top 3 Scanner names by RVOL and write ONE line each: what's the catalyst, and is volume confirming it? Check at the close how the three traded versus any low-RVOL name you were tempted by.",
    },
  ],
};
