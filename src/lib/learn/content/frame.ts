import type { LearnModule } from "../types";

/* Module 1 — The Frame & the Math. Mindset (Douglas) and risk math (Tharp)
 * come BEFORE chart reading: the research consensus is that risk-first is what
 * separates traders who survive long enough to get good. Sources: Mark Douglas
 * (Trading in the Zone), Van Tharp (R-multiples/expectancy), Brett Steenbarger
 * (process grading), Barber/Odean base-rate studies, ESMA CFD rules. */

export const frameModule: LearnModule = {
  key: "frame",
  title: "The Frame & the Math",
  tagline:
    "Probabilistic thinking and risk math first — the part that decides whether you survive long enough to get good.",
  lessons: [
    {
      slug: "probabilistic-mindset",
      title: "Thinking in Probabilities",
      summary:
        "Mark Douglas's five truths: why an edge is only an odds shift, and why four losses in a row says nothing about your system.",
      minutes: 6,
      sections: [
        {
          heading: "An edge is an odds shift, nothing more",
          paragraphs: [
            "A trading edge is not a prediction machine. It is a setup that, over a large number of attempts, wins slightly more than it loses in R-terms. A 55% win rate with equal-sized wins and losses is a real, bankable edge — and it still loses 45 times out of 100.",
            "This is the single mental shift that separates traders who execute calmly from traders who flinch: you stop needing THIS trade to work, because the edge only exists across the series.",
          ],
        },
        {
          heading: "Douglas's five truths",
          paragraphs: [
            "Mark Douglas (Trading in the Zone) reduced the probabilistic frame to five statements. Professional desks like SMB still teach them verbatim:",
          ],
          bullets: [
            "Anything can happen — any single trade can lose, no matter how clean.",
            "You don't need to know what happens next to make money — the edge plays out over the series.",
            "Wins and losses are randomly distributed within the edge — streaks carry no signal.",
            "An edge is only a higher probability of one outcome over another.",
            "Every moment in the market is unique — this pullback is not the last pullback.",
          ],
        },
        {
          heading: "Variance vs a broken edge",
          paragraphs: [
            "A 60% setup loses 4 in a row about once every 39 sequences — it WILL happen to you, repeatedly, with nothing wrong. The probabilistic question after a losing streak is never \"do I feel bad\" but \"did I follow the rules on each of those trades?\"",
            "If the rules were followed, the streak is variance — keep size constant and keep executing. If the rules were broken, the streak is feedback — that's what the journal and the mistake tags are for. Confusing the two is how traders abandon working systems at the bottom of normal drawdowns.",
          ],
          callout: {
            kind: "tip",
            text: "After any losing streak, open the Journal and check rule-adherence per trade BEFORE you touch your sizing or your system.",
          },
        },
        {
          heading: "What this changes in practice",
          paragraphs: [
            "Position size stays constant within a system, because no single trade deserves more conviction than the edge itself. Outcomes get graded by process (was it in the playbook, was the stop honored?) and not by P&L. And a red day after rule-following trades is a GOOD day in learning terms — Steenbarger calls this tracking your \"learning P&L\" separately from your financial P&L.",
          ],
        },
      ],
      takeaways: [
        "An edge is a probability shift over a series, not a forecast for this trade.",
        "Wins and losses distribute randomly inside an edge — streaks alone carry no information.",
        "A 60% system loses 4 in a row regularly; that is variance, not failure.",
        "After a streak, audit rule-adherence, not feelings — variance and broken-edge look identical on the equity curve.",
        "Grade trades by process, not by outcome.",
      ],
      quiz: [
        {
          q: "Your 60% win-rate setup just lost 4 trades in a row, all executed exactly per the rules. What does this tell you about the system?",
          options: [
            "The edge is gone — stop trading the setup",
            "Essentially nothing — this is normal variance for a 60% system",
            "The win rate was never really 60%",
            "Size should be doubled to recover faster",
          ],
          answer: 1,
          explain:
            "A 60% system loses 4 straight roughly once every 39 sequences. Rule-following losses are variance; only rule-breaking losses are feedback.",
        },
        {
          q: "In Douglas's frame, what IS an edge?",
          options: [
            "A way of knowing what the market will do next",
            "A pattern that wins at least 70% of the time",
            "A higher probability of one outcome over another, played out over many trades",
            "Inside information about order flow",
          ],
          answer: 2,
          explain:
            "An edge is only an odds shift. It says nothing about any single trade — which is exactly why no single trade deserves extra size or extra emotion.",
        },
        {
          q: "Why should position size stay constant within a system?",
          options: [
            "Because brokers require it",
            "Because no single trade is more likely to win than the edge itself — 'conviction' on one trade is noise",
            "Because larger size increases the win rate",
            "It shouldn't — size up when you feel confident",
          ],
          answer: 1,
          explain:
            "Wins are randomly distributed within the edge. Feeling confident about one specific trade is exactly the prediction-thinking the probabilistic frame removes.",
        },
        {
          q: "You finished red on the day, but every trade was in the playbook with stops honored. How does process-grading score this day?",
          options: [
            "A bad day — you lost money",
            "A good day — the process held; the P&L is variance",
            "Neutral — only weekly P&L matters",
            "A bad day — playbook trades should not lose",
          ],
          answer: 1,
          explain:
            "Steenbarger's 'learning P&L': a red day of rule-following trades is normal variance, while a green day of off-plan trades is the real warning sign.",
        },
      ],
      appLinks: [
        { label: "Journal — rule adherence lives here", path: "/journal" },
      ],
      drill:
        "Open the Journal, take your last 5 closed trades, and label each one 'rules followed' or 'rules broken' — ignore the P&L column completely while you do it.",
    },
    {
      slug: "r-multiples-expectancy",
      title: "R-Multiples & Expectancy",
      summary:
        "Van Tharp's framework: define risk before entry, measure every outcome in R, and judge the system by its expectancy — not its win rate.",
      minutes: 7,
      sections: [
        {
          heading: "1R: the unit that makes trades comparable",
          paragraphs: [
            "Before entry, you define where the trade is wrong — the stop. The distance from entry to stop, times your size, is 1R: the amount you have agreed to lose if the setup fails. Every outcome is then expressed as a multiple of that unit: a win of twice your risk is +2R, a stopped-out trade is −1R.",
            "R makes a €60 scalp and a €600 swing comparable, because both are measured against what they risked. Without R, your journal is just a list of euro amounts distorted by whatever size you happened to use.",
          ],
        },
        {
          heading: "Expectancy: the only number a system owes you",
          paragraphs: [
            "Expectancy = (win% × average win in R) − (loss% × average loss in R). It is the average R you earn per trade over the series.",
            "A 40% win rate with +2.5R average winners and −1R losers has an expectancy of +0.40R per trade — a printing press. A 70% win rate with +0.5R winners and −1.5R losers loses money. Win rate alone tells you almost nothing; the R-distribution is the system.",
          ],
          callout: {
            kind: "tip",
            text: "Your Journal page already computes expectancy and profit factor from your executions — that's the number to watch, not the win rate.",
          },
        },
        {
          heading: "Why losers must stay at −1R",
          paragraphs: [
            "The whole framework rests on the loss side being capped. One −4R loss (a widened stop, a 'it will come back' hold) wipes out ten +0.4R-expectancy trades of progress. Journal datasets from the major trade-tracking products show the same pattern: traders who move stops turn an intended −1R into −1.5R to −2R on average.",
            "Letting one loser run is not one mistake — it is paying away weeks of edge.",
          ],
        },
        {
          heading: "Reading your own R-distribution",
          paragraphs: [
            "Once trades are logged in R, patterns become visible: a cluster of −1R with a few +2R and +3R outliers is a healthy momentum profile. Many small +0.3R wins with occasional −2R hits is the classic 'picking up pennies in front of a steamroller' profile — profitable-feeling, negative-expectancy.",
            "Profit factor (gross wins ÷ gross losses) summarizes the same thing: below 1.0 loses money; a setup that can't hold 1.2 over 20+ trades doesn't deserve live money.",
          ],
        },
      ],
      takeaways: [
        "1R = planned entry-to-stop risk; every outcome is a multiple of it.",
        "Expectancy = (win% × avg win R) − (loss% × avg loss R) — the average R per trade.",
        "A 40% win rate can be highly profitable; a 70% win rate can lose. The R-distribution is the system.",
        "The framework only works if losers stay capped near −1R.",
        "Profit factor below ~1.2 over 20+ trades = the setup goes back to sim.",
      ],
      quiz: [
        {
          q: "You buy at 100 with a stop at 95 and exit at 110. What is the trade in R?",
          options: ["+1R", "+2R", "+10R", "+0.5R"],
          answer: 1,
          explain:
            "1R = 100 − 95 = 5 points of risk. The exit captured 10 points = +2R.",
        },
        {
          q: "System A: 40% win rate, +2.5R avg win, −1R avg loss. System B: 70% win rate, +0.5R avg win, −1.5R avg loss. Which makes money?",
          options: [
            "Both — high win rate always wins",
            "Only B",
            "Only A — its expectancy is +0.40R; B's is −0.10R",
            "Neither",
          ],
          answer: 2,
          explain:
            "A: 0.4×2.5 − 0.6×1 = +0.40R per trade. B: 0.7×0.5 − 0.3×1.5 = −0.10R per trade. Win rate without the R-distribution is meaningless.",
        },
        {
          q: "Why is a single −4R loss so damaging to a +0.4R-expectancy system?",
          options: [
            "It triggers a margin call",
            "It erases roughly ten trades' worth of expected progress",
            "It resets the win rate",
            "It isn't — one trade never matters",
          ],
          answer: 1,
          explain:
            "At +0.4R expected per trade, a −4R hit costs ten trades of edge. Capping losers at −1R is what the rest of the math stands on.",
        },
        {
          q: "What does a profit factor of 0.9 over 25 trades tell you about a setup?",
          options: [
            "It's fine — anything near 1 is healthy",
            "It loses money (gross losses exceed gross wins) — demote it to sim-only",
            "It needs more size",
            "Profit factor can't be judged under 100 trades",
          ],
          answer: 1,
          explain:
            "Profit factor = gross wins ÷ gross losses; below 1.0 the setup is net-negative. The common product threshold: below 1.2 over 20+ trades, it goes back to simulation.",
        },
      ],
      appLinks: [
        { label: "Journal — expectancy & profit factor", path: "/journal" },
        { label: "Backtest — R-profile of a strategy", path: "/backtest" },
      ],
      drill:
        "Take your last 10 closed trades from the Journal and convert each to an R-multiple using your intended stop. Compute your own expectancy by hand once — it sticks better than reading it.",
    },
    {
      slug: "position-sizing-cfd",
      title: "Position Sizing & CFD Leverage",
      summary:
        "The 1% fixed-fractional rule, the sizing formula, and the CFD-specific rules (ESMA leverage caps, margin close-out, financing) that apply to a CFD account at an EU retail broker. CFD rules differ by country; this lesson uses the EU rules.",
      minutes: 8,
      sections: [
        {
          heading: "Risk a fixed fraction, size from the stop",
          paragraphs: [
            "The consensus risk canon: risk no more than 1% of the account per trade (2% absolute ceiling). On a €15,000 account, 1% = €150 of risk — that is your 1R in money terms.",
            "Size is then DERIVED, never chosen: size = (account × risk%) ÷ (entry − stop). Entry 50.00, stop 48.50 → €1.50 of risk per share → €150 ÷ €1.50 = 100 shares. A tighter stop allows more shares for the same risk; a wider stop forces fewer. Size is the output of the stop, not an expression of confidence.",
          ],
        },
        {
          heading: "Why 1% and not 5%",
          paragraphs: [
            "Drawdown math is brutally non-linear: a 20% drawdown needs +25% to recover, a 50% drawdown needs +100%. At 1% risk, a 10-loss streak (which a 55% system will eventually produce) costs about 9.6% of the account — uncomfortable, recoverable. At 5% risk the same streak costs 40% — and most traders break the rules before the math even finishes them.",
          ],
        },
        {
          heading: "CFDs: what the leverage actually does",
          paragraphs: [
            "On a CFD you post margin, not the full position. Under ESMA rules (which bind EU retail accounts): maximum 5:1 leverage on individual stocks (20:1 on major indices), a margin close-out at 50% — the broker force-closes positions when account equity falls below half the required margin — plus negative balance protection per account.",
            "Leverage does NOT change the sizing formula. Risk is still entry-to-stop × size; margin only determines how much cash the position ties up. The danger is psychological: 5:1 leverage lets you open a position five times larger than your cash would otherwise allow, and the formula quietly becomes 'whatever margin permits' instead of '1% at the stop'.",
          ],
          callout: {
            kind: "warning",
            text: "CFD positions held overnight pay daily financing. A swing trade that needs weeks to work fights a constant cost headwind — check the financing rate BEFORE planning a multi-week CFD hold.",
          },
        },
        {
          heading: "The base rates, honestly",
          paragraphs: [
            "The risk disclosures that EU CFD brokers must publish put retail accounts losing money at roughly three in four; across brokers the disclosed range is about 74–89%. Academic studies are harsher on day trading specifically: Barber and Odean's Taiwan dataset found over 80% of day traders lose, with around 1% reliably profitable; a Brazilian futures study found about 3% of persistent day traders profitable at all.",
            "These numbers are not a reason to quit — they are the reason the rules exist. The population that loses is overwhelmingly the population trading without fixed-fractional sizing, without hard stops, and without a journal. The guardrails are the edge over that population.",
          ],
        },
      ],
      takeaways: [
        "Risk ≤1% of the account per trade; on €15k that is €150 = 1R.",
        "Size = (account × risk%) ÷ (entry − stop). Size is derived from the stop, never from conviction.",
        "Drawdowns compound non-linearly: −20% needs +25% back; −50% needs +100%.",
        "ESMA CFD rules: 5:1 stock leverage, 50% margin close-out, negative balance protection — leverage changes margin, not the sizing formula.",
        "Overnight CFD financing makes long multi-week holds structurally expensive.",
        "~3 in 4 retail CFD accounts lose money; the guardrails are what separate you from that base rate.",
      ],
      quiz: [
        {
          q: "Account €15,000, risk 1%, entry 42.00, stop 40.50. How many shares?",
          options: ["150", "100", "375", "1,000"],
          answer: 1,
          explain:
            "1R = €150. Risk per share = 42.00 − 40.50 = €1.50. €150 ÷ €1.50 = 100 shares.",
        },
        {
          q: "What does 5:1 CFD leverage change in the position-sizing formula?",
          options: [
            "Risk per trade can be 5× larger",
            "Nothing — it only reduces the margin the position ties up; risk is still entry-to-stop × size",
            "The stop can be 5× wider",
            "Expectancy improves 5×",
          ],
          answer: 1,
          explain:
            "Leverage is a financing arrangement, not a risk model. The 1%-at-the-stop rule is unchanged; leverage just makes it possible (and tempting) to break it.",
        },
        {
          q: "At what point does ESMA's margin close-out force-close retail CFD positions?",
          options: [
            "When the position is down 5%",
            "When account equity falls below 50% of the required margin",
            "Only when the account hits zero",
            "Never — close-outs are voluntary",
          ],
          answer: 1,
          explain:
            "The 50% margin close-out rule is the mechanical backstop — but if it ever fires, position sizing failed long before.",
        },
        {
          q: "Why is a 50% drawdown so much worse than two 25% drawdowns in sequence feels?",
          options: [
            "It isn't — drawdowns are linear",
            "Because recovery is non-linear: −50% requires +100% just to get back to even",
            "Because brokers charge fees on drawdowns",
            "Because it resets the win rate",
          ],
          answer: 1,
          explain:
            "Recovery percentage = drawdown ÷ (1 − drawdown). The deeper the hole, the disproportionately harder the climb — which is why risk per trade stays small.",
        },
      ],
      appLinks: [
        { label: "Risk Calc — sizes this for you", path: "/risk" },
        { label: "Trade Plan — stop and size before entry", path: "/plan" },
      ],
      drill:
        "Open Risk Calc and size your next three candidate trades at exactly 1% risk from their real structure stops. Compare the result to what you would have traded by feel.",
    },
    {
      slug: "stops-atr",
      title: "Stops: Structure + ATR",
      summary:
        "Where stops actually belong: behind structure, distance-checked with ATR — and why a moved stop is the single most expensive mistake in journal datasets.",
      minutes: 6,
      sections: [
        {
          heading: "A stop is the price where the idea is wrong",
          paragraphs: [
            "A stop is not a pain threshold and not a fixed euro amount — it is the price at which the setup's premise has failed. For a long pullback entry, that is below the swing low that defined the pullback; for a breakout, below the breakout level that should now act as support.",
            "If the premise-failure price makes the position too large to afford at 1% risk, the answer is fewer shares or no trade — never a closer, premise-less stop.",
          ],
        },
        {
          heading: "ATR: volatility-aware distance",
          paragraphs: [
            "Average True Range measures how far the instrument normally travels in a day. A stop placed inside one daily ATR of entry sits inside the market's routine noise and will be hit by randomness, not by a failed premise.",
            "The practical pattern: stop = structure level − a buffer of roughly 0.5–1× ATR (for longs). The structure gives the stop its meaning; the ATR buffer keeps it outside the noise. A volatile name like a fresh news gapper needs a wider stop and therefore a SMALLER position — same 1R, different geometry.",
          ],
          callout: {
            kind: "tip",
            text: "The Risk page computes ATR-based stop suggestions per position — sanity-check every manual stop against it.",
          },
        },
        {
          heading: "The moved-stop tax",
          paragraphs: [
            "Across the big journaling products' datasets, the most expensive tagged mistake is widening a stop after entry: an intended −1R loss becomes −1.5R to −2R on average. The psychology is always the same — the stop approach feels like 'about to be proven right if I just give it room'.",
            "The probabilistic frame from lesson one already answered this: anything can happen on a single trade, and the premise HAS failed at that price. The trade that 'would have come back' is survivorship memory; the journal records the ones that didn't.",
          ],
        },
        {
          heading: "When moving a stop is correct",
          paragraphs: [
            "Stops move in exactly one direction: toward profit, behind new structure, after the trade has moved in your favor — the trailing logic covered in the exits lesson. A stop that only ratchets can lock in R but can never grow the loss.",
          ],
        },
      ],
      chart: {
        ticker: "AMD",
        period: "6mo",
        overlays: ["ema20"],
        caption:
          "AMD daily. Note how far routine red days travel — a stop inside that daily range is noise-bait. Structure (prior swing lows) plus an ATR buffer puts the stop where only a failed premise reaches it.",
      },
      takeaways: [
        "A stop marks premise failure, not pain tolerance.",
        "Place it behind structure, buffered by ~0.5–1× ATR to clear routine noise.",
        "Wider stop ⇒ smaller size, same 1R. If that's unaffordable, skip the trade.",
        "Widening a stop turns −1R into −1.5R to −2R on average — the most expensive tagged mistake in journal datasets.",
        "Stops only ever move toward profit, behind new structure.",
      ],
      quiz: [
        {
          q: "Your long entry's premise-failure level needs a stop so wide that 1% risk allows only a tiny position. What now?",
          options: [
            "Use a closer stop so the size is worth it",
            "Take the tiny position or skip — the stop belongs at premise failure",
            "Raise risk to 3% for this one trade",
            "Enter without a stop and watch it manually",
          ],
          answer: 1,
          explain:
            "Size is derived from the stop, never the reverse. A premise-less closer stop converts a defined-risk trade into coin-flip noise.",
        },
        {
          q: "Why does a stop placed within one daily ATR of entry usually fail?",
          options: [
            "Brokers hunt it",
            "It sits inside the instrument's routine daily range — randomness reaches it, not premise failure",
            "ATR has nothing to do with stops",
            "Because ATR only works on indices",
          ],
          answer: 1,
          explain:
            "ATR is the instrument's normal daily travel. Inside that band, getting stopped tells you nothing about the setup — you paid 1R to learn that prices wiggle.",
        },
        {
          q: "Per journaling-product datasets, what does the average widened stop actually cost?",
          options: [
            "Nothing measurable",
            "It turns an intended −1R into roughly −1.5R to −2R",
            "About −10R per occurrence",
            "It usually saves the trade",
          ],
          answer: 1,
          explain:
            "The moved-stop tax is the most expensive mistake tag in aggregate. The trades that 'came back' are remembered; the journal records the rest.",
        },
        {
          q: "Which stop adjustment is legitimate?",
          options: [
            "Widening it as price approaches, to give the trade room",
            "Removing it during news to avoid a wick-out",
            "Raising it behind new structure after the trade moves in your favor",
            "Moving it to break-even immediately after entry, always",
          ],
          answer: 2,
          explain:
            "Stops ratchet one way — toward profit, behind structure the market has actually built. (Instant break-even stops feel safe but usually sit inside noise; that's exit-management, covered later.)",
        },
      ],
      appLinks: [
        { label: "Risk — ATR stop suggestions", path: "/risk" },
        { label: "Trade Plan — stop is a required field", path: "/plan" },
      ],
      drill:
        "For your current open positions, write down the structure level + ATR-buffered stop each one SHOULD have, then compare against the stop you actually have (or don't). Fix any premise-less stop today.",
    },
  ],
};
