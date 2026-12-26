import { Alert } from "@mui/material";

/** Shown on pages whose data comes from Financial Modeling Prep when no key is set. */
export default function FmpKeyNote({ what }: { what: string }) {
  return (
    <Alert severity="info" sx={{ mb: 2 }}>
      {what} needs a free Financial Modeling Prep key. Create one at financialmodelingprep.com, put it in the .env file as
      FMP_API_KEY=your-key, then restart with docker compose up -d. Without a key this page stays empty.
    </Alert>
  );
}
