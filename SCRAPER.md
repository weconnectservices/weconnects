# Interactive website scraper

## Isolated AI decision service

Set `SCRAPER_GROQ_API_KEY` to enable the scraper-specific Groq client. It is never read from `GROQ_API_KEY`, agent credentials, or the call-agent service. The client sends a compact, redacted browser summary and validates its JSON response against an allow-listed action schema. It cannot return JavaScript or selectors for the browser to execute. When this key is not set or Groq is unavailable, the existing bounded Playwright state machine remains available.

Open `/controller?tab=scraping`, enter the listing URL, and use Crawl options to set the contact target and enable authentication. Supply a username/email and optionally a password and login URL. Auto mode supports ordinary forms, modal dialogs, email/password steps and popup login windows. Advanced authentication selectors can adapt unfamiliar forms.

When a supported OTP field appears, the Railway job waits for the code entered in the controller. If the site sends a magic sign-in link, the controller asks the admin to paste that link and opens it inside the same isolated browser session. Each challenge is tied to its authenticated admin, consumed once and removed on cancellation. Credentials, codes, and links are not saved. CAPTCHA and passkey challenges are not bypassed. Preview frames mask form inputs and omit URL query strings.

Result pages are processed in page order: every detected ad/listing card is opened one at a time before pagination advances. Navigation and category-menu links are excluded from ad targets. Listing pages attempt multiple non-destructive phone/email reveal controls, retain phone-less listings in Records, and capture a public seller-profile link when one is exposed.

The globe uses daytime imagery. Pins require a listing-specific address/location label, prefer matching website-provided coordinates, and otherwise use the address geocoder; labels distinguish website coordinates, address matches and approximate areas. Website coordinates and geocoding results cannot guarantee a property's exact position.

Elapsed time is displayed as a digital `HH:MM:SS` timer. Estimated time to the requested contact count uses the observed contact rate; OTP waiting time is excluded. The estimate is unavailable until a contact is found, and extraction can finish earlier if available listings run out. **Stop & keep contacts** performs an owner-authorized graceful cancellation and returns all completed records and phone-ready contacts so they remain downloadable or assignable.

## Runtime

Deploy the repository root to Railway using the root `Dockerfile` (the root `railway.json` selects it automatically). Do not deploy a single file or only the `scraper-service` folder: the image also compiles `lib/universal-extractor.ts`. Set `SCRAPER_SERVICE_SECRET` and `SCRAPER_ALLOWED_ORIGINS` on Railway. Set the identical `SCRAPER_SERVICE_SECRET` plus Railway's public URL as `SCRAPER_SERVICE_URL` in both Vercel and local `.env`.

The browser calls Railway directly with a short-lived token minted by the authenticated Next.js admin route, avoiding Vercel's request-duration limit. Railway must run one replica because jobs and verification handoffs are held in process memory. A restart loses pending jobs.

CAPTCHA, passkeys, external consent and arbitrary custom authentication are not automated. Magic links require the authorized admin to copy the received link into the popup. It does not guarantee compatibility with every website. Validate a representative authorized target before using large contact limits.

Craigslist is recognized as an email/handle identity flow. The scraper waits for the hydrated field rather than analyzing a transient loading shell. Any CAPTCHA, account challenge, or email-link verification must still be completed by the authorized administrator; it is not bypassed.

## Checks

- `npx tsc --noEmit`
- `node --test tests/universal-extractor.test.cjs tests/auth-state-machine.test.cjs tests/scrape-interaction.test.cjs`
