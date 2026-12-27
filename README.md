# NOVA

Single-file build: `index.html` is the whole site. No build step, no dependencies.

## Deploying

- `main` is the deploy branch. A commit to `main` is a production deployment on Vercel (project `nova-ai-wine-tau`).
- Vercel's free plan allows roughly 100 deployments a day. Past that, pushes are dropped silently: no deployment row, no error, no commit check. A burst of pushes, or a run of the old drag-and-drop upload flow, can use the cap up. It resets at the UTC day boundary (02:00 Cairo).
- If a push does not show up in the Vercel Deployments tab within about a minute, check the day's deployment count before debugging the Git connection. The connection itself does not need touching.
- Verify a deploy by comparing the live page against the committed file, not by the deployment row alone.

## Backend

`api/chat.js` is one stateless Vercel function. It reads the model key from the `GEMINI_KEY` environment variable (never from the page) and runs the web search: it queries the news feeds, reads the top pages, and hands the model numbered sources to cite. Nothing is stored; every request carries its own thread.

`vercel.json` gives that function up to 60 seconds so a search has time to read pages.

## Keys

No key, token or secret may live in `index.html` or in any other file served to the browser. The page talks only to `/api/chat`, and that function reads its key from the environment. If the route is down the page says so; it never falls back to a key shipped in the page.
