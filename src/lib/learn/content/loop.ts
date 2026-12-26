import type { LearnModule } from "../types";

/* Module 4 — The Loop. The part the research says actually compounds skill:
 * exits measured with MFE/MAE, a mistake taxonomy with cost-per-tag, the
 * Steenbarger/Bellafiore daily report card + weekly review, and Bellafiore's
 * playbook-building method as the capstone. */

export const loopModule: LearnModule = {
  key: "loop",
  title: "The Improvement Loop",
  tagline:
    "Exits you can measure, mistakes you can price, and the report-card cycle that turns the journal into a coach.",
  lessons: [
    {
      slug: "exits-mfe-mae",
      title: "Exits, MFE & MAE",
      summary:
        "Max favorable / max adverse excursion turn 'am I exiting well?' from a feeling into two numbers — and they calibrate your stops and targets for you.",
      minutes: 7,
      sections: [
        {
          heading: "Two numbers hiding in every closed trade",
          paragraphs: [
            "MFE (max favorable excursion) is the best the trade EVER looked — the peak open profit during the hold. MAE (max adverse excursion) is the worst — the deepest drawdown before the trade resolved. Both are facts of the price path, independent of where you actually exited.",
            "Your exit sits somewhere between those extremes, and the gap between exit and MFE is the cost of your exit skill. The coach review on the Journal page computes both per trade, plus the capture ratio: how much of the best available move you kept.",
          ],
        },
        {
          heading: "What MAE calibrates: stops",
          paragraphs: [
            "Plot the MAE of your WINNING trades. If winners routinely draw down −0.6R before working, a stop at −0.5R is amputating winners — too tight for the entries you actually take. If winners almost never see worse than −0.3R, your −1R stop is oversized and your position could be bigger for the same risk.",
            "MAE answers the stop question with YOUR data, not a rule of thumb.",
          ],
        },
        {
          heading: "What MFE calibrates: targets and trails",
          paragraphs: [
            "If your average winner's MFE is +2.4R but your average realized win is +0.9R, you are systematically paying a 60%+ giveback — exits are the weak link, not entries. Common fixes, in order of gentleness: scale half at +1R and trail the rest; trail behind each new higher low; or simply hold to the planned target instead of grabbing the first green.",
            "The reverse pattern matters too: if MFE barely exceeds realized wins, you're already exiting near the highs — stop tinkering with exits and work on entries or selection instead.",
          ],
          callout: {
            kind: "tip",
            text: "Exit efficiency = realized P&L ÷ best achievable exit. Track it as one trending number; improving it 10 points is usually worth more than a new setup.",
          },
        },
        {
          heading: "Exit rules beat exit feelings",
          paragraphs: [
            "Every exit decision made mid-trade competes with adrenaline. The playbook fix: the exit logic (scale point, trail method, hard target) is written in the Trade Plan BEFORE entry, and mid-trade you only execute it. 'I'll know it when I see it' is how +2.4R of available move becomes +0.9R of realized win.",
          ],
        },
      ],
      chart: {
        ticker: "AMD",
        period: "1y",
        overlays: ["ema20"],
        caption:
          "AMD daily. Pick any swing you might have traded: mark where it would have peaked (MFE) and how deep it pulled against you first (MAE) — then ask where YOUR exit rules would have put you.",
      },
      takeaways: [
        "MFE = best the trade looked; MAE = worst. Your exit's distance from MFE is your exit skill, priced.",
        "Winners' MAE distribution calibrates stops with your own data.",
        "Big MFE-vs-realized gap = exits are the weak link; tiny gap = work on entries instead.",
        "Capture/exit-efficiency ratio is one trending number for exit skill.",
        "Exit logic is written before entry; mid-trade you only execute.",
      ],
      quiz: [
        {
          q: "Your winning trades' average MFE is +2.4R but your average realized winner is +0.9R. What does this say?",
          options: [
            "Entries are bad",
            "You systematically give back most of the available move — exits are the weak link",
            "The system has no edge",
            "Nothing — MFE is theoretical",
          ],
          answer: 1,
          explain:
            "A 60%+ giveback between peak and realized is an exit-skill problem with named fixes: scale + trail, structure trails, or honoring the planned target.",
        },
        {
          q: "Winners in your journal routinely draw down −0.6R before working. Your stop sits at −0.5R. The MAE read?",
          options: [
            "Stops are fine",
            "The stop amputates winners — it's inside the adverse excursion your own entries produce",
            "Stop trading the setup",
            "Move stops to −0.1R",
          ],
          answer: 1,
          explain:
            "MAE of WINNERS shows how much room your entries genuinely need. A stop inside that band converts winners into −1R losses.",
        },
        {
          q: "When should the exit logic (scale, trail, target) be decided?",
          options: [
            "Mid-trade, reacting to the tape",
            "Before entry, written in the plan — mid-trade you only execute it",
            "After the trade, in review",
            "Exits can't be planned",
          ],
          answer: 1,
          explain:
            "Mid-trade decisions compete with adrenaline and loss-aversion. Pre-written exits are how the available R actually gets captured.",
        },
        {
          q: "Your realized wins are already ~90% of MFE. Where should improvement effort go?",
          options: [
            "Exits — always exits",
            "Entries and trade selection — exit skill is already near the ceiling",
            "Doubling size",
            "Adding indicators",
          ],
          answer: 1,
          explain:
            "A 90% capture ratio leaves almost nothing on the table. Effort follows the data — and the data says exits aren't the constraint.",
        },
      ],
      appLinks: [
        { label: "Journal — coach review computes MFE/MAE", path: "/journal" },
        { label: "Trade Plan — write exits before entry", path: "/plan" },
      ],
      drill:
        "Run the coach review on your last three closed trades in the Journal and note each capture ratio. If the average is under 50%, pick ONE exit rule (e.g. scale half at +1R, trail the rest) and apply it to the next five trades.",
    },
    {
      slug: "mistake-taxonomy",
      title: "The Mistake Taxonomy",
      summary:
        "Thirteen tags that put a price on every rule violation — and the cascade pattern (revenge → oversized → moved stop) that empties accounts.",
      minutes: 7,
      sections: [
        {
          heading: "Mistakes have a measurable cost",
          paragraphs: [
            "The core practice shared by every serious journaling product: tag each trade's rule violations from a FIXED list, then monthly, sort the tags by total R lost. The output is a ranked price list of your own bad habits — and the most expensive tag becomes next month's single improvement goal.",
            "Without tags, review collapses into vibes ('I was undisciplined this week'). With tags, it's an invoice.",
          ],
        },
        {
          heading: "The taxonomy",
          paragraphs: ["Thirteen tags, grouped by trade phase — use them verbatim:"],
          bullets: [
            "Entry: FOMO Entry (chased after the move) · No Plan (no written setup/stop/target) · Not in Playbook (valid-ish, but not one of MY setups) · Oversized (risk above 1%) · Bad R:R (under 2:1 at entry)",
            "Management: Moved Stop (widened after entry) · No Stop (none at all — lethal on CFDs)",
            "Exit: Early Exit (cut a winner with no exit signal) · Late Exit / Gave Back (held through the reversal past the signal)",
            "Psychological: Revenge Trade (re-entered to win it back) · Overtraded (B-grade noise beyond the daily count)",
            "Discipline: Wrong Hours (outside my profitable window) · Hit Daily Limit (breached or traded past the daily loss limit)",
          ],
        },
        {
          heading: "The cascade",
          paragraphs: [
            "Blow-up days are rarely one mistake — they're a documented chain: a loss triggers a Revenge Trade, which arrives Oversized, which makes the stop 'impossible to take' so it becomes Moved Stop, which ends in Hit Daily Limit. Four tags, one afternoon.",
            "The chain has one cheap break point: the FIRST link. A hard rule — after any stop-out, no re-entry in the same name for 30 minutes — costs almost nothing and breaks the cascade before it compounds.",
          ],
          callout: {
            kind: "warning",
            text: "If you tag honestly for one month, expect ONE tag to account for half the lost R. That concentration is good news: one habit, one month, half the leak.",
          },
        },
        {
          heading: "Tagging without lying to yourself",
          paragraphs: [
            "Tag at the day's end, not mid-trade; tag from the written plan (a trade can only violate a rule that existed before entry); and tag winners too — an off-plan winner gets its tags, because process-grading doesn't care that variance paid you this time. The scariest journal pattern is profitable rule-breaking: it trains the exact habit that eventually meets its true odds.",
          ],
        },
      ],
      takeaways: [
        "Fixed taxonomy + monthly cost-per-tag = a ranked invoice of your habits.",
        "13 tags across entry / management / exit / psychological / discipline.",
        "The blow-up cascade: revenge → oversized → moved stop → daily limit. Break the FIRST link (30-min re-entry ban).",
        "Tag winners too — profitable rule-breaking is the most dangerous pattern in a journal.",
        "The most expensive tag becomes next month's single goal.",
      ],
      quiz: [
        {
          q: "What turns mistake-tagging from vibes into an invoice?",
          options: [
            "Writing longer journal notes",
            "Summing R lost per tag monthly and ranking the tags by cost",
            "Tagging only losing trades",
            "Using more tags per trade",
          ],
          answer: 1,
          explain:
            "Cost-per-tag converts 'I was undisciplined' into 'Moved Stop cost me 6.2R this month' — which is fixable because it's specific.",
        },
        {
          q: "The classic blow-up cascade runs…",
          options: [
            "Early exit → overtrade → wrong hours",
            "Revenge trade → oversized → moved stop → daily limit breached",
            "No plan → bad R:R → early exit",
            "FOMO → early exit → FOMO",
          ],
          answer: 1,
          explain:
            "Each link makes the next more likely. The cheap intervention is at link one: a 30-minute re-entry ban after any stop-out.",
        },
        {
          q: "An off-plan FOMO entry made +1.8R. How is it tagged?",
          options: [
            "No tags — it won",
            "FOMO Entry (and any other violations) — winners get tagged because variance paying you doesn't validate the process",
            "Tagged as 'good instinct'",
            "Deleted from the journal",
          ],
          answer: 1,
          explain:
            "Profitable rule-breaking trains the habit at exactly the moment it's most reinforcing. The tag preserves the truth the P&L hides.",
        },
        {
          q: "After honest tagging, one tag usually accounts for roughly…",
          options: [
            "An equal share with all others",
            "Half the lost R — concentration that makes the fix tractable",
            "Almost nothing",
            "All winning trades",
          ],
          answer: 1,
          explain:
            "Mistake costs concentrate heavily. One habit, one focused month, half the leak — that's why the taxonomy feeds the report card.",
        },
      ],
      appLinks: [
        { label: "Journal — tag your round-trips' notes", path: "/journal" },
        { label: "Alerts — set a daily-loss tripwire", path: "/alerts" },
      ],
      drill:
        "Tag your last 10 closed trades from the taxonomy (day-end honesty, winners included). Sum the R lost per tag and write down the single most expensive one — that's your goal for the month, used in the next lesson.",
    },
    {
      slug: "report-card-review",
      title: "The Daily Report Card & Weekly Review",
      summary:
        "One monthly goal, graded daily in two minutes; one 30-minute weekly review with a fixed agenda. The highest-signal coaching loop in the literature.",
      minutes: 7,
      sections: [
        {
          heading: "One goal, graded daily",
          paragraphs: [
            "The Steenbarger/Bellafiore Daily Report Card: pick ONE improvement goal per month (your most expensive mistake tag from the last lesson), and grade yourself on it every trading day — a letter grade plus one line of why. Two minutes, after the close.",
            "The single-goal constraint is the design. Working on everything is working on nothing; one month of daily grades on ONE habit is how professional desks actually move behavior.",
          ],
        },
        {
          heading: "The morning half",
          paragraphs: [
            "The report card has a pre-market side too: a mindset grade (1–5: sleep, stress, tilt-risk) and today's risk budget derived from it. Feeling like a 2/5 after a losing week? Today trades at half size or sim-only. The desk version of this is a risk manager doing it TO you; solo, the report card is the risk manager.",
          ],
          callout: {
            kind: "tip",
            text: "Pre-market in this app: Market page regime + AI brief + Scanner, then the mindset grade, THEN the watchlist. The grade comes before the candidates so the candidates can't argue.",
          },
        },
        {
          heading: "The weekly review — 30 minutes, fixed agenda",
          paragraphs: ["Same slot every week (Saturday morning works), six steps:"],
          bullets: [
            "1. Write the week's P&L narrative in three sentences — what actually happened.",
            "2. Compare the week's metrics to your 30-day baseline (win rate, expectancy, avg R) — flag anything ±15%.",
            "3. Sort the week's trades by RULE-ADHERENCE, not P&L — best-executed first.",
            "4. Find the pattern break: which setup, hour, or tag produced the damage?",
            "5. Write three observations — sentences, not feelings.",
            "6. Make ONE measurable rule change for next week. One.",
          ],
        },
        {
          heading: "Monthly: close the loop",
          paragraphs: [
            "Once a month: recompute cost-per-tag, check whether the month's goal-tag actually shrank (the report card's grades say why or why not), review per-setup expectancy and demote anything under 1.2 profit factor over 20+ trades to sim-only, and pick next month's goal from the new most-expensive tag.",
            "Swing-trading caveat: stats on fewer than ~15 trades are noise. If the week only produced four trades, run the 'weekly' review bi-weekly and judge patience, not numbers.",
          ],
        },
      ],
      takeaways: [
        "One monthly goal (the most expensive tag), graded daily with a letter + one line.",
        "Morning: mindset grade 1–5 sets today's risk budget BEFORE looking at candidates.",
        "Weekly 30-min fixed agenda: narrative → baseline deltas → adherence sort → pattern break → 3 observations → ONE rule change.",
        "Monthly: cost-per-tag refresh, setup demotions under PF 1.2, next goal.",
        "Under ~15 trades, stretch the review window — small samples grade patience, not stats.",
      ],
      quiz: [
        {
          q: "How many improvement goals does the Daily Report Card track at once?",
          options: ["Five", "One", "As many as needed", "None — it tracks P&L"],
          answer: 1,
          explain:
            "The single-goal constraint is the mechanism: one habit, graded daily for a month, actually moves. Everything-at-once moves nothing.",
        },
        {
          q: "You wake up at 2/5 — bad sleep, still tilted from yesterday's stop-outs. The report card's morning half says…",
          options: [
            "Trade normally — feelings are noise",
            "Today's risk budget shrinks: half size or sim-only, decided BEFORE seeing the watchlist",
            "Skip the journal today",
            "Double down to win it back",
          ],
          answer: 1,
          explain:
            "The mindset grade exists to set the risk budget before the candidates can argue you out of it. That's the solo version of a desk risk manager.",
        },
        {
          q: "In the weekly review, trades are sorted by…",
          options: [
            "P&L, biggest winner first",
            "Rule-adherence — best-executed first, regardless of outcome",
            "Ticker alphabetically",
            "Holding time",
          ],
          answer: 1,
          explain:
            "Sorting by adherence is process-grading in action: the best TRADE of the week might be a −1R loss that followed every rule.",
        },
        {
          q: "A setup shows profit factor 1.05 over 24 trades this quarter. The monthly review's action?",
          options: [
            "Keep trading it — it's profitable",
            "Demote it to sim-only until it proves PF ≥1.2 — live money goes to setups that earn it",
            "Double its size",
            "Delete the journal entries",
          ],
          answer: 1,
          explain:
            "PF 1.05 over a real sample is paying spread and stress for nothing. The demotion threshold protects capital for the setups with demonstrated edge.",
        },
      ],
      appLinks: [
        { label: "Market — pre-market regime", path: "/market" },
        { label: "Dashboard — AI brief + movers", path: "/dashboard" },
        { label: "Journal — the week's raw material", path: "/journal" },
      ],
      drill:
        "Start tonight: write your first report-card line (grade + one sentence on this month's goal-tag). Then book a fixed 30-minute weekly slot and run the six steps on this week's trades — even if it's only three trades.",
    },
    {
      slug: "build-your-playbook",
      title: "Capstone: Build Your Playbook",
      summary:
        "Bellafiore's method: archive your best trades as named plays, fund the setups that earn it, and let per-setup expectancy decide what you actually trade.",
      minutes: 6,
      sections: [
        {
          heading: "You are not 'a trader' — you trade specific plays",
          paragraphs: [
            "The PlayBook method from SMB Capital: a developing trader's job is to collect THEIR best trades — the ones that fit their eye and personality — and write each up as a named, repeatable play. Trade those bigger; cut everything else smaller or to zero.",
            "You already hold three candidate plays from this course: the 20-EMA pullback, the ORB on in-play names, and the base breakout at highs. The capstone is turning 'setups I know' into 'plays I own' with your own data.",
          ],
        },
        {
          heading: "The five variables of a play write-up",
          paragraphs: [
            "Bellafiore's write-up template asks five questions of every archived trade:",
          ],
          bullets: [
            "Big Picture — what was the market regime doing? (your Market page)",
            "Intraday Fundamentals / Catalyst — why was THIS stock in play?",
            "Technicals — the levels and structure that framed the trade",
            "Tape / Price Action — what the actual trigger looked like as it fired",
            "Intuition — what you felt; over time this calibrates from noise into pattern-recognition",
          ],
        },
        {
          heading: "Per-setup expectancy decides funding",
          paragraphs: [
            "Once trades are journaled against named plays, each play develops its own expectancy, profit factor and capture ratio. The funding rule from the review lesson applies per-play: PF ≥1.2 over 20+ trades keeps live money; below that, the play trades sim-only until it earns its way back. Your best play earns the size increases — measured, by its own numbers, never by how confident it feels.",
          ],
          callout: {
            kind: "tip",
            text: "'Is this trade in my playbook?' is a yes/no question at entry. If the answer is no and you take it anyway, that's the Not-in-Playbook tag — priced monthly like every other habit.",
          },
        },
        {
          heading: "The path from here",
          paragraphs: [
            "The loop is now complete and it runs weekly: trade only named plays at 1% risk → tag honestly → coach-review the exits → grade the daily report card → weekly six-step review → monthly cost-per-tag and play-funding decisions. The course ends here; the compounding starts here. Re-run any lesson's quiz whenever a rule goes soft — the retake threshold exists exactly for rusty months.",
          ],
        },
      ],
      takeaways: [
        "Collect and write up YOUR best trades as named plays — five variables each.",
        "Three starter plays from this course: 20-EMA pullback, in-play ORB, base breakout at highs.",
        "Per-play expectancy and PF decide funding: ≥1.2 over 20+ trades = live; below = sim.",
        "'In my playbook?' is a hard yes/no at entry — no is a priced tag.",
        "The loop runs weekly from here; the course is the entry ticket, the journal is the coach.",
      ],
      quiz: [
        {
          q: "Per the PlayBook method, what earns a setup more size?",
          options: [
            "Confidence after a winning streak",
            "Its own measured numbers: PF ≥1.2 over a 20+ trade sample",
            "Being recommended online",
            "A strong feeling at the open",
          ],
          answer: 1,
          explain:
            "Funding follows demonstrated per-play expectancy. Feelings size up at exactly the wrong times; samples don't.",
        },
        {
          q: "The five variables of a play write-up are…",
          options: [
            "Open, high, low, close, volume",
            "Big picture, catalyst, technicals, tape, intuition",
            "Entry, stop, target, size, P&L",
            "Fear, greed, hope, regret, relief",
          ],
          answer: 1,
          explain:
            "Bellafiore's template forces the full context to be recorded — including intuition, which calibrates into real pattern-recognition only when written down.",
        },
        {
          q: "A trade idea looks decent but matches none of your named plays. The playbook answer?",
          options: [
            "Take it big — opportunity is opportunity",
            "Skip it, or take it knowing it earns the Not-in-Playbook tag and gets priced at month-end",
            "Add it to the playbook mid-trade",
            "Take it untracked",
          ],
          answer: 1,
          explain:
            "The playbook IS the edge-boundary. Outside it you're trading someone else's game — allowed, but tagged, priced and reviewed.",
        },
        {
          q: "What is the correct order of the weekly improvement loop?",
          options: [
            "Trade → hope → repeat",
            "Trade named plays at 1% → tag → coach-review exits → daily report card → weekly review → monthly funding decisions",
            "Backtest daily, trade monthly",
            "Review first, trade later",
          ],
          answer: 1,
          explain:
            "Each stage feeds the next: tags price the habits, the report card fixes one, the monthly review reallocates capital to the plays earning it.",
        },
      ],
      appLinks: [
        { label: "Setups — your three starter plays, flagged daily", path: "/setups" },
        { label: "Backtest — pressure-test a play's rules", path: "/backtest" },
        { label: "Journal — per-play stats live here", path: "/journal" },
      ],
      drill:
        "Write up your single best trade of the last six months using the five variables — one page, honestly. That's playbook page one. Then write the worst trade the same way; that's the page that pays for the course.",
    },
  ],
};
