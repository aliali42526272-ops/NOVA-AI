# NOVA

Single-file build: `index.html` is the whole site. No build step, no dependencies.

## Deploying

- `main` is the deploy branch. A commit to `main` is a production deployment on Vercel (project `nova-ai-wine-tau`).
- Vercel's free plan allows roughly 100 deployments a day. Past that, pushes are dropped silently: no deployment row, no error, no commit check. A burst of pushes, or a run of the old drag-and-drop upload flow, can use the cap up. It resets at the UTC day boundary (02:00 Cairo).
- If a push does not show up in the Vercel Deployments tab within about a minute, check the day's deployment count before debugging the Git connection. The connection itself does not need touching.
- Verify a deploy by comparing the live page against the committed file, not by the deployment row alone.
