-- Base currency per user. Every existing user keeps euro totals: the default is EUR, as before.
ALTER TABLE "users" ADD COLUMN "base_currency" TEXT NOT NULL DEFAULT 'EUR';

-- Cash flows are stored in the user's base currency, not always in euro. Rows keep their values.
ALTER TABLE "cash_flows" RENAME COLUMN "amount_eur" TO "amount";
