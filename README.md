# ShalomStockManagement

CrunchNum POS admin website (Vite + React + Tailwind/shadcn).

## Run locally

```
npm install
npm run dev      # http://localhost:5173
npm run build    # production files in dist/
```

Settings go in a `.env` file (not committed):

```
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
```

The Android POS app is on the `android-app` branch. Server setup and deploy steps: see `server/README.md`.
