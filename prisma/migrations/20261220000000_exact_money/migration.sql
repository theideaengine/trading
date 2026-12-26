-- Money and quantities become exact decimals instead of floating point.
--
-- Scales: quantities (shares) 8 decimals, unit prices and rates 8 decimals, cash amounts 4 decimals.
-- Market-data series (daily prices, exchange rates, fund weights), alert thresholds and the health percentage
-- stay floating point: they are measurements, not bookkeeping.
--
-- Nothing is rounded silently. The check below stops the whole migration, with nothing changed, if any
-- stored value has digits beyond its column's new scale. Float noise beyond 15 significant digits is not
-- counted (a double carries no more than that).

DO $$
DECLARE
  spec text[][] := ARRAY[
    ['watchlist_items', 'target_price', '8'],
    ['portfolios', 'cash', '4'],
    ['portfolios', 'account_value', '4'],
    ['portfolios', 'margin_used', '4'],
    ['portfolios', 'net_deposits', '4'],
    ['portfolios', 'interest_paid', '4'],
    ['positions', 'shares', '8'],
    ['positions', 'avg_cost', '8'],
    ['positions', 'current_price', '8'],
    ['positions', 'market_value', '8'],
    ['positions', 'unrealized_pnl', '8'],
    ['trades', 'shares', '8'],
    ['trades', 'price', '8'],
    ['trades', 'fees', '4'],
    ['dividends', 'shares', '8'],
    ['dividends', 'gross_rate', '8'],
    ['dividends', 'gross_amount', '4'],
    ['dividends', 'withholding_tax', '4'],
    ['dividends', 'net_amount', '4'],
    ['lots', 'shares', '8'],
    ['lots', 'cost_basis', '8'],
    ['lots', 'fees', '4'],
    ['lots', 'close_price', '8'],
    ['lots', 'close_fees', '4'],
    ['lots', 'realized_gain', '4'],
    ['portfolio_snapshots', 'total_value', '4'],
    ['portfolio_snapshots', 'total_cost', '4'],
    ['portfolio_snapshots', 'cash_flow', '4'],
    ['journal_entries', 'planned_stop', '8'],
    ['journal_entries', 'planned_target', '8'],
    ['cash_flows', 'amount_eur', '4']
  ];
  i int;
  n bigint;
  msg text := '';
BEGIN
  FOR i IN 1..array_length(spec, 1) LOOP
    EXECUTE format(
      'SELECT count(*) FROM %I WHERE %I IS NOT NULL AND %I::numeric <> round(%I::numeric, %s)',
      spec[i][1], spec[i][2], spec[i][2], spec[i][2], spec[i][3]
    ) INTO n;
    IF n > 0 THEN
      msg := msg || format(' %s.%s (%s rows)', spec[i][1], spec[i][2], n);
    END IF;
  END LOOP;
  IF msg <> '' THEN
    RAISE EXCEPTION 'Exact-money migration stopped, nothing was changed. These columns hold digits beyond the new scale:%', msg;
  END IF;
END
$$;

ALTER TABLE "watchlist_items" ALTER COLUMN "target_price" SET DATA TYPE DECIMAL(20, 8) USING "target_price"::numeric;
ALTER TABLE "portfolios" ALTER COLUMN "cash" SET DATA TYPE DECIMAL(20, 4) USING "cash"::numeric;
ALTER TABLE "portfolios" ALTER COLUMN "account_value" SET DATA TYPE DECIMAL(20, 4) USING "account_value"::numeric;
ALTER TABLE "portfolios" ALTER COLUMN "margin_used" SET DATA TYPE DECIMAL(20, 4) USING "margin_used"::numeric;
ALTER TABLE "portfolios" ALTER COLUMN "net_deposits" SET DATA TYPE DECIMAL(20, 4) USING "net_deposits"::numeric;
ALTER TABLE "portfolios" ALTER COLUMN "interest_paid" SET DATA TYPE DECIMAL(20, 4) USING "interest_paid"::numeric;
ALTER TABLE "positions" ALTER COLUMN "shares" SET DATA TYPE DECIMAL(24, 8) USING "shares"::numeric;
ALTER TABLE "positions" ALTER COLUMN "avg_cost" SET DATA TYPE DECIMAL(20, 8) USING "avg_cost"::numeric;
ALTER TABLE "positions" ALTER COLUMN "current_price" SET DATA TYPE DECIMAL(20, 8) USING "current_price"::numeric;
ALTER TABLE "positions" ALTER COLUMN "market_value" SET DATA TYPE DECIMAL(20, 8) USING "market_value"::numeric;
ALTER TABLE "positions" ALTER COLUMN "unrealized_pnl" SET DATA TYPE DECIMAL(20, 8) USING "unrealized_pnl"::numeric;
ALTER TABLE "trades" ALTER COLUMN "shares" SET DATA TYPE DECIMAL(24, 8) USING "shares"::numeric;
ALTER TABLE "trades" ALTER COLUMN "price" SET DATA TYPE DECIMAL(20, 8) USING "price"::numeric;
ALTER TABLE "trades" ALTER COLUMN "fees" DROP DEFAULT;
ALTER TABLE "trades" ALTER COLUMN "fees" SET DATA TYPE DECIMAL(20, 4) USING "fees"::numeric;
ALTER TABLE "trades" ALTER COLUMN "fees" SET DEFAULT 0;
ALTER TABLE "dividends" ALTER COLUMN "shares" SET DATA TYPE DECIMAL(24, 8) USING "shares"::numeric;
ALTER TABLE "dividends" ALTER COLUMN "gross_rate" SET DATA TYPE DECIMAL(20, 8) USING "gross_rate"::numeric;
ALTER TABLE "dividends" ALTER COLUMN "gross_amount" SET DATA TYPE DECIMAL(20, 4) USING "gross_amount"::numeric;
ALTER TABLE "dividends" ALTER COLUMN "withholding_tax" DROP DEFAULT;
ALTER TABLE "dividends" ALTER COLUMN "withholding_tax" SET DATA TYPE DECIMAL(20, 4) USING "withholding_tax"::numeric;
ALTER TABLE "dividends" ALTER COLUMN "withholding_tax" SET DEFAULT 0;
ALTER TABLE "dividends" ALTER COLUMN "net_amount" SET DATA TYPE DECIMAL(20, 4) USING "net_amount"::numeric;
ALTER TABLE "lots" ALTER COLUMN "shares" SET DATA TYPE DECIMAL(24, 8) USING "shares"::numeric;
ALTER TABLE "lots" ALTER COLUMN "cost_basis" SET DATA TYPE DECIMAL(20, 8) USING "cost_basis"::numeric;
ALTER TABLE "lots" ALTER COLUMN "fees" DROP DEFAULT;
ALTER TABLE "lots" ALTER COLUMN "fees" SET DATA TYPE DECIMAL(20, 4) USING "fees"::numeric;
ALTER TABLE "lots" ALTER COLUMN "fees" SET DEFAULT 0;
ALTER TABLE "lots" ALTER COLUMN "close_price" SET DATA TYPE DECIMAL(20, 8) USING "close_price"::numeric;
ALTER TABLE "lots" ALTER COLUMN "close_fees" DROP DEFAULT;
ALTER TABLE "lots" ALTER COLUMN "close_fees" SET DATA TYPE DECIMAL(20, 4) USING "close_fees"::numeric;
ALTER TABLE "lots" ALTER COLUMN "close_fees" SET DEFAULT 0;
ALTER TABLE "lots" ALTER COLUMN "realized_gain" SET DATA TYPE DECIMAL(20, 4) USING "realized_gain"::numeric;
ALTER TABLE "portfolio_snapshots" ALTER COLUMN "total_value" SET DATA TYPE DECIMAL(20, 4) USING "total_value"::numeric;
ALTER TABLE "portfolio_snapshots" ALTER COLUMN "total_cost" SET DATA TYPE DECIMAL(20, 4) USING "total_cost"::numeric;
ALTER TABLE "portfolio_snapshots" ALTER COLUMN "cash_flow" DROP DEFAULT;
ALTER TABLE "portfolio_snapshots" ALTER COLUMN "cash_flow" SET DATA TYPE DECIMAL(20, 4) USING "cash_flow"::numeric;
ALTER TABLE "portfolio_snapshots" ALTER COLUMN "cash_flow" SET DEFAULT 0;
ALTER TABLE "journal_entries" ALTER COLUMN "planned_stop" SET DATA TYPE DECIMAL(20, 8) USING "planned_stop"::numeric;
ALTER TABLE "journal_entries" ALTER COLUMN "planned_target" SET DATA TYPE DECIMAL(20, 8) USING "planned_target"::numeric;
ALTER TABLE "cash_flows" ALTER COLUMN "amount_eur" SET DATA TYPE DECIMAL(20, 4) USING "amount_eur"::numeric;
