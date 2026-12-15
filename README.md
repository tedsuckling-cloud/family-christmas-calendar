# 🎄 Family Christmas Planner

A shared calendar for the Christmas holidays (24 Dec 2026 – 2 Jan 2027).
Each day has **Plans** (things that are happening, in time order) and **Ideas** (suggestions anyone can 👍, with the favourites at the top).
There are no logins: anyone with the link can add, edit, move, delete or vote.

## Put it online (about 5 minutes)

1. **Vercel → Add New → Project →** import this GitHub repo. Leave every setting as it is and click **Deploy**.
2. In the new project open **Storage → Create Database → Upstash for Redis** (the free plan is plenty) and connect it to this project.
   Vercel adds the `KV_REST_API_URL` and `KV_REST_API_TOKEN` settings for you.
3. **Deployments → ⋯ → Redeploy** so the site picks up the database.
4. Share the `.vercel.app` link in the family group chat.

Until a database is connected, the site shows a red "Test mode" message and nothing is saved.

## Changing things

- **Dates covered:** edit `START` and `END` near the top of the script in `index.html`.
- **Highlighted days:** edit the `SPECIAL` list just below them.

## Prestige Day page (kept separate)

A bring-a-plate list for Prestige Day: Snacks, Mains, Sweets, Plates & bits, plus an editable When & Where.
It has its own data (`prestige:` keys in the same database) and never links to, or loads anything from, the planner.

To give the Prestige crowd an address that can't reach the planner:
**Vercel → this project → Settings → Domains → Add** a free `.vercel.app` name with "prestige" in it (e.g. `prestige-day.vercel.app`).
`middleware.js` makes any address containing "prestige" show only the Prestige Day page; the planner and its data return nothing there.
Share only that address. (The page is also at `/prestige.html` on the main address for family use.)

## Run it on your computer

```
npm install
npm run dev
```

Then open http://localhost:3000. Without a database it uses memory, so changes reset on restart.
