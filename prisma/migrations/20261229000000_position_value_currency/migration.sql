-- Which currency a synced position's value and profit are in. Filled by the next broker sync.
ALTER TABLE "positions" ADD COLUMN "value_currency" TEXT;
