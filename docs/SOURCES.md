# Job sources and sign-ins: research

Findings (December 2026) behind the requirements for job sources, lead verification and signed-in reading ([PRD.md](PRD.md#functional-requirements) FR-10 to FR-12; [BRD.md](BRD.md#risks-and-mitigations) constraints and risks) and the related work in the [PLAN.md](PLAN.md#backlog) backlog. Requirements live in the PRD and BRD and work items in the PLAN backlog; this page holds only the evidence. Items marked *(unverified)* rest on secondary or vendor sources and must be checked before they are relied on.

## Facebook and other social sites

- Facebook Jobs closed in 2022–23; the Groups API was removed in Graph API v19 (2024); reading other Pages' posts needs Meta app review for Page Public Content Access. No API route fits a single-user sheet. ([PPCA](https://developers.facebook.com/docs/features-reference/page-public-content-access), [Groups API](https://techcrunch.com/2024/02/05/meta-cuts-off-third-party-access-to-facebook-groups-leaving-developers-and-customers-in-disarray/amp))
- Signed out, Facebook shows fragments of Page posts and almost nothing of groups; web search finds indexed public posts only.
- Telegram public channels have a server-rendered preview at `t.me/s/<channel>` without login (public channels only, sometimes empty). *(unverified: no official terms found)*
- Reddit API access needs approval since November 2025; X bans crawling without written consent; Discord bans automating a user account ("self-bot") and closes such accounts. ([Reddit](https://www.redditapis.com/reddit-responsible-builder-policy), [X](https://techcrunch.com/2023/09/08/x-updates-its-terms-to-ban-crawling-and-scraping), [Discord](https://discord.com/terms/guidelines))

## Terms of service and account risk

- Meta ToS §3.2.3 bans automated collection without permission, and Meta's own guidance applies it to logged-in use; *Meta v. Bright Data* (2024) found logged-off scraping of public data outside the terms. Automation inside the user's signed-in Facebook session is exactly what the terms cover. ([Meta](https://developers.facebook.com/docs/development/terms-and-policies/automated-data-collection/), [ruling](https://techcrunch.com/2024/01/24/court-rules-in-favor-of-a-web-scraper-bright-data-which-meta-had-used-and-then-sued))
- LinkedIn's User Agreement §8.2 bans crawlers, bots and browser add-ons; the stated penalty is restricted functionality or account restriction. ([LinkedIn tools policy](https://www.linkedin.com/help/linkedin/answer/a1341387), [User Agreement](https://www.linkedin.com/help/linkedin/answer/90586))
- Indeed's licence is personal, non-commercial job search and bans bots for Indeed Apply; Glassdoor bans robots without consent. ([Indeed](https://www.indeed.com/legal?hl=en)) *(Glassdoor unverified)*
- Realistic risk for this product: not legal action but an account restriction, highest on LinkedIn, Facebook and Discord. A few user-initiated page reads look like normal use; clicking, scrolling and paginating for the user is what the terms target.
- Prompt injection is worse in a signed-in session: page text could steer the agent toward the user's accounts. Every browser-agent vendor warns about it. ([Claude in Chrome safety](https://support.claude.com/en/articles/12902428-use-claude-in-chrome-safely))

## Agents that can use the user's browser

| Agent | User's own signed-in browser | Unattended / scheduled | Notes |
|---|---|---|---|
| Claude in Chrome (extension; also Claude Code `--chrome`) | Yes, desktop Chrome | Scheduled tasks exist; unattended runs with Chrome tools reported to stall *(unverified, [issue](https://github.com/anthropics/claude-code/issues/40669))* | Never creates accounts or bypasses bot checks; asks before sensitive actions; desktop only ([docs](https://code.claude.com/docs/en/chrome)) |
| ChatGPT Atlas agent mode | Yes (logged-in mode) | Not documented | Pauses on sensitive sites; no saved passwords ([help](https://help.openai.com/en/articles/12628199-chatgpt-atlas-agent-mode)) |
| ChatGPT agent | No: cloud browser; the user signs in by takeover and sign-ins can persist | Scheduled tasks on web and mobile; agent use in them not documented | Works from the phone ([scheduled tasks](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt)) |
| Codex Chrome extension | Yes, Chrome on macOS and Windows | Not documented | Not available in the EU or UK ([docs](https://developers.openai.com/codex/app/chrome-extension)) |
| Gemini in Chrome (auto browse) | Yes, or a cloud browser without logins | Unclear | Asks before sending or submitting; daily task caps ([help](https://support.google.com/gemini/answer/16821166)) |
| Perplexity Comet | Yes | Scheduled tasks could not act in the browser at launch *(unverified)* | Shown to obey hidden page instructions |
| Chrome DevTools MCP `--autoConnect`, Playwright MCP `--extension` | Yes, via the running Chrome | No: Chrome asks to allow each connection (DevTools MCP) | Vendor-neutral, but the machine and Chrome must be running ([DevTools](https://developer.chrome.com/docs/devtools/agents/use-cases/auto-connect), [Playwright](https://playwright.dev/mcp/configuration/browser-extension)) |

Every tool hands sign-ins and captchas back to the user; none solves them. Conclusion: "the user's browser" is available on a desktop with the user present and unreliable in unattended scheduled runs, so a run must work without it and treat it as an extra (BRD constraints). Where a session persists (the user's own Chrome on the desktop, ChatGPT agent's cloud browser after a takeover sign-in), a scheduled run can reuse it without the user, so the rules let any run use an existing session and queue a sign-in task only when it is missing; an approved form waits for a run with a browser instead of going back to the user.

## Mobile

- Start and schedule runs from the phone: ChatGPT scheduled tasks (iOS, Android); Claude Dispatch sends a phone task to the user's desktop, which can then use Chrome with the user's sign-ins *(research preview)*; Gemini Agent on Android and iOS (rolling out by country). ([Gemini Android](https://blog.google/products-and-platforms/products/chrome/gemini-in-chrome-android-auto-browse/))
- Signed-in browsing from the phone: ChatGPT agent's cloud browser with persisted sign-ins is the most practical, but it is not the user's own browser. Claude in Chrome is desktop-only; Comet's iOS agent reportedly does not browse *(unverified)*.
- Handing over a post: sharing from the Facebook or LinkedIn app usually passes only a link, which a signed-out agent may not open; copying the post text is the reliable fallback. The Google Sheets app can add a row from the phone.

## Structured sources and verification signals

- schema.org `JobPosting` JSON-LD on employer pages gives `datePosted`, `validThrough`, `hiringOrganization`, `jobLocation`; Google drops listings whose `validThrough` has passed. ([Google](https://developers.google.com/search/docs/appearance/structured-data/job-posting))
- Public applicant-tracking job boards without auth: Greenhouse `boards-api.greenhouse.io/v1/boards/{token}/jobs`, Lever `api.lever.co/v0/postings/{site}?mode=json` (EU: `api.eu.lever.co`), Ashby `api.ashbyhq.com/posting-api/job-board/{name}`; Recruitee, Personio and Teamtailor feeds *(unverified)*. ([Greenhouse](https://developers.greenhouse.io/job-board.html))
- Adzuna has a free keyed API (keys would need a connector, never the sheet); Sweden's Arbetsförmedlingen publishes open data; no public API found for EURES, Töötukassa, cv.ee or cvkeskus.ee *(unverified)*.
- LinkedIn guest job pages open without login and show "No longer accepting applications" when closed; the guest endpoints are unofficial and still under §8.2.
- Scam signals (FTC): upfront fees, overpay-and-refund cheques, gift-card or crypto payment, high pay for little work, unsolicited text offers, portals asking for ID or bank details early, contact moved to Telegram or WhatsApp. Verify through a site or number the user already knows, not one the poster gives. A LinkedIn verified badge confirms the company Page and poster's workplace; its absence proves nothing. ([FTC](https://consumer.ftc.gov/articles/job-scams), [LinkedIn badge](https://www.linkedin.com/help/linkedin/answer/a6275638))
