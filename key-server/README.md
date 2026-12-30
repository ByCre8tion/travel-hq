# Tripsextant key server

Tripsextant is a public website, so it can't hold API keys: anyone could copy them. This small
Cloudflare Worker holds them instead. The app sends it a short request with your passcode, the
Worker adds the right key, asks the service (Google, Viator, FlightAware, Unsplash and so on), and sends back
only what the app needs. It also keeps the shared cost groups and the booking emails you forward.

Everything here is optional. With no key server, Tripsextant works as before with the free map and
free data sources. Each service lights up on its own when you add its key.

| Service | What you get in Tripsextant | Cost |
| --- | --- | --- |
| Google Maps (Places) | Ratings, opening hours, phone, website and photos on Things to do | Finding a place: free. Details: 1,000 free a month, then $20 per 1,000. Photos: 1,000 free a month, then $7 per 1,000 |
| Google map and directions | Google maps on the Dashboard, the Map page, each trip's Overview and the Plan tab, with walk and drive directions for each day | Map loads: 10,000 free a month, then $7 per 1,000. Directions: 10,000 free a month, then $5 per 1,000 |
| Viator | Tours and tickets with "from" prices on activities | Free |
| FlightAware AeroAPI | Live status, delays, gates and bag belts on flight tickets | First $5 of use a month is free (Personal plan, card needed) |
| Plaid | Card and bank purchases on each trip's Money tab, matched to the day, the stop and your plan | Trial plan: free for up to 10 bank or card logins |
| Unsplash | Better photos when you add a place or an activity | Free: 50 searches an hour |
| Ticketmaster | Concerts, games and shows near each stop while you're there | Free: 5,000 requests a day |
| Travel Buddy | "Do I need a visa?" under Documents on each trip | Free: 120 checks a month |
| CloudMailin | An address you forward booking emails to. They wait on the Tickets tab | Free: 10,000 emails a month |
| Cloudflare D1 | Keeps the shared cost groups and forwarded emails | Free plan: 100,000 writes a day |
| Cloudflare Workers | Runs this key server | Free plan: 100,000 requests a day |

Google prices are from Google's price list in December 2026. Check
[mapsplatform.google.com/pricing](https://mapsplatform.google.com/pricing/) for today's prices.
Step 3 shows how to cap Google's daily use so a mistake can't run up a bill.

You need to sign up for each service yourself. Claude can't create accounts or handle keys for you.

---

## 1. Create the Worker on Cloudflare (about 5 minutes)

1. Sign up or sign in at [dash.cloudflare.com](https://dash.cloudflare.com). The free plan is enough.
2. Open **Workers & Pages**, click **Create**, then **Create Worker** (start from "Hello World").
3. Name it `tripsextant-keys` and click **Deploy**.
4. Click **Edit code**. Delete everything in the editor, paste in all of [`worker.js`](worker.js) from
   this folder, and click **Deploy**.
5. Copy the Worker's address. It looks like `https://tripsextant-keys.YOUR-NAME.workers.dev`.
6. Make a passcode: a long passphrase only you know, for example five random words.
7. Go to the Worker's **Settings**, then **Variables and Secrets**, click **Add**, choose type
   **Secret**, name it `APP_TOKEN` and paste the passcode. Click **Deploy**.

If you use the command line instead: in this folder run `npx wrangler deploy`, then
`npx wrangler secret put APP_TOKEN` (and the same for each key below).

## 2. Connect Tripsextant

1. **Services** is in Tripsextant itself, not in Cloudflare. Open
   [bycre8tion.github.io/travel-hq](https://bycre8tion.github.io/travel-hq/). At the top of the
   page, just under the menu, a small bar reads "Saved automatically in this browser" with **Back up**,
   **Restore** and **Services**: click **Services**. (It's also the **Connect services** link on a
   trip's Things tab.) If you don't see it, reload with Cmd+Shift+R (Ctrl+Shift+R on Windows).
2. Paste the Worker address and your passcode, then click **Save and check**.
3. The sheet lists each service as **Connected** or **No key yet**. Add keys in the steps below,
   then click **Save and check** again.

The address and passcode are saved only in that browser. They are never in backups. Do this once on
each browser or device you use. **Disconnect** removes them.

## 3. Google Maps

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and create a project, for
   example "Tripsextant".
2. Open **Billing** and link a billing account. Google asks for a card even for the free monthly use.
3. Open **APIs & Services**, then **Library**, and turn on these three:
   - **Places API (New)**
   - **Routes API**
   - **Maps JavaScript API**
4. **Server key** (for places and directions). Go to **APIs & Services**, then **Credentials**, then
   **Create credentials**, then **API key**. Edit the new key:
   - Name: `Tripsextant server`
   - Application restrictions: **None** (Cloudflare calls Google from changing addresses)
   - API restrictions: **Restrict key**, and tick only **Places API (New)** and **Routes API**

   Save, copy the key, and add it to the Worker as a **Secret** named `GOOGLE_KEY`.
5. **Browser key** (for the map itself). Create a second API key and edit it:
   - Name: `Tripsextant map`
   - Application restrictions: **Websites**, and add `https://bycre8tion.github.io/*`
   - API restrictions: **Restrict key**, and tick only **Maps JavaScript API**

   Save, copy it, and add it to the Worker as a **Secret** named `MAPS_BROWSER_KEY`.
   A map key has to reach the browser, so it isn't truly secret. The website lock in this step is
   what protects it. Keeping it in the Worker keeps it out of the public code.
6. **Cap the cost.** For each of the three APIs, open it under **APIs & Services**, go to
   **Quotas & System Limits**, and set a lower daily limit. Suggested starting points for one person:
   - Places API (New): 100 requests a day
   - Routes API: 300 requests a day
   - Maps JavaScript API: 300 map loads a day

   Then go to **Billing**, then **Budgets & alerts**, and create a $1 budget with email alerts.
7. Back in Tripsextant, open **Services** and click **Save and check**. **Google Maps** and
   **Google map and directions** should both say **Connected**.

How Tripsextant uses Google, following Google's terms:

- Ratings, hours and photos show only on the Things tab, never on the free map, and are not saved.
  Only Google's place ID is saved, so the same place is found again.
- When the Google map is connected, it replaces the drawn maps on the Dashboard, the Map page and
  each trip's Overview, and the free map on the Plan tab. Your visited countries and trip pins are
  drawn on top of it. Each map is loaded once per visit and reused as you move around, so one visit
  uses only a few of the 10,000 free map loads a month. On the Plan tab, pick a day to see
  walk and drive times for each leg. Tap a leg for step-by-step directions. Directions are fetched
  only for the day you pick, held in memory for that visit, and shown only on the Google map.
- Live turn-by-turn GPS isn't built into the app. **Start GPS in Google Maps** opens the Google Maps
  app, which navigates from where you are. Google's terms don't let other apps rebuild that part.
- Drive times don't include live traffic (traffic would bill at a higher Google price).

If the map key is turned down (wrong website, API not turned on, billing off), Tripsextant says so
and shows the free map instead.

## 4. Viator (tours with prices)

1. Sign up as an affiliate partner at
   [partnerresources.viator.com](https://partnerresources.viator.com) and verify your email.
2. In the Viator partner account, open **Tools** and find your **Affiliate API key** (Basic access
   is enough).
3. Add it to the Worker as a **Secret** named `VIATOR_KEY`.

Tour links come from Viator's API and may carry your affiliate code. To try Viator's test data first,
add a plain variable `VIATOR_BASE` set to `https://api.sandbox.viator.com/partner`, and delete it
when you switch to your live key.

## 5. FlightAware (live flight status)

1. Sign up for AeroAPI at [flightaware.com/aeroapi](https://www.flightaware.com/aeroapi/) and choose
   the **Personal** plan. It needs a card. The first $5 of use each month is free.
2. In the AeroAPI portal, create an API key.
3. Add it to the Worker as a **Secret** named `AEROAPI_KEY`.

Tripsextant checks a flight only while you look at its ticket, from 2 days before it leaves, and at
most once every 10 minutes. The Worker also keeps each answer for 5 minutes.

## Flight prices (SerpApi, optional)

1. Sign up at [serpapi.com](https://serpapi.com). The free plan was 250 searches a month in December 2026.
2. Copy the key and add it to the Worker as a **Secret** named `SERPAPI_KEY`.
3. Deploy the new `worker.js`, then open **Services** in the app and press **Save and check**.

The same key gives flight prices, who sells each flight, and hotel prices per site. One search is used each time you
tap Search, the day strip or calendar prices, or Anywhere, one more for flights back, one for "Who has it cheapest?",
one for a hotel search and one for each hotel you open. The price step in New trip uses two. "Check prices again" uses one for each different search on your list, at most 8. The same search
again within 30 minutes (3 hours for Cheapest days and Anywhere) is free.

## 6. Plaid (card and bank purchases)

Plaid connects to your bank so each trip's **Money** tab can list what you spent, matched to the day,
the stop and the things in your plan, with "extra" spending shown apart. You sign in to your bank in
Plaid's own window: Tripsextant and this Worker never see your bank password or account numbers.

1. Sign up at [dashboard.plaid.com/signup](https://dashboard.plaid.com/signup). The **Trial** plan is
   free for up to 10 bank or card logins and works with most US banks, including Chase, American
   Express, Capital One, Citi and Bank of America. Plaid only offers the Trial to new accounts.
2. In the Plaid dashboard open **Developers**, then **Keys**. Copy your `client_id` and a secret:
   the **Sandbox** secret to try it with Plaid's test bank, or the **Production** secret for your
   real banks once Plaid turns on Production for your account.
3. In Cloudflare, add three **Secrets** to the Worker:
   - `PLAID_CLIENT_ID`: your client_id
   - `PLAID_SECRET`: the secret
   - `BANK_KEY`: a new long passphrase that only you know, not the same as `APP_TOKEN`. The Worker
     uses it to lock each bank connection before sending it to your browser, so a copy taken from
     your browser is useless without it. Keep it in your password manager. If you change it, connect
     your banks again.
4. For real banks, add a plain variable `PLAID_ENV` set to `production`. Without it the Worker uses
   Plaid's sandbox, where you sign in with the test user `user_good` and password `pass_good`.
5. Some banks (Chase and Capital One, for example) sign you in on their own website. On a phone that
   needs a way back to Tripsextant: in the Plaid dashboard add
   `https://bycre8tion.github.io/travel-hq/` under **API**, then **Allowed redirect URIs**, and add
   a plain variable `PLAID_REDIRECT_URI` with the same address.
6. In Tripsextant open **Services** and click **Save and check**. **Bank and card feeds (Plaid)**
   shows **Connected**. Then open a trip, go to **Money**, and click **Connect a bank or card**.

Connect each bank only once: a second link to the same bank uses another of your free logins.
**Remove** under Card spending disconnects the bank at Plaid too. Purchases you already added stay.

No Plaid? **Import a statement** on the Money tab reads a CSV file you download from your card's
website. It's read in your browser and never uploaded, so it works without the key server.

## 7. Shared bill splitting and storage (Cloudflare D1)

Shared cost groups and forwarded emails need a small database.

1. In Cloudflare open **Storage & Databases**, then **D1 SQL Database**, and create one named `tripsextant`.
2. Open the Worker, then **Settings**, then **Bindings**, click **Add**, choose **D1 database**, set the
   variable name to `DB` and pick `tripsextant`. Click **Deploy**.
3. In Tripsextant open **Services** and click **Save and check**. **Shared bill splitting** says **Connected**.

The Worker makes its own tables the first time it needs them. If you deploy with `npx wrangler deploy`, add the
binding to `wrangler.toml` first, or the deploy takes it away.

## 8. Unsplash (photos)

1. Sign up at [unsplash.com/developers](https://unsplash.com/developers), then make an app at
   [unsplash.com/oauth/applications](https://unsplash.com/oauth/applications). It's free.
2. Copy the **Access Key** (not the Secret Key) and add it to the Worker as a **Secret** named `UNSPLASH_KEY`.

Tripsextant follows Unsplash's rules: photos load from Unsplash, each one names its photographer with a link, and
Unsplash is told when you use one. A photo you already have is never swapped.

## 9. Ticketmaster (events)

1. Sign up at [developer-account.ticketmaster.com](https://developer-account.ticketmaster.com/user/register). It's free.
2. Copy the **Consumer Key** and add it to the Worker as a **Secret** named `TICKETMASTER_KEY`.

Tap **Events** next to a stop on the Things tab. It covers North America, Europe, Australia and New Zealand well, and
most other places hardly at all.

## 10. Travel Buddy (visa check)

1. Sign up at [rapidapi.com](https://rapidapi.com/TravelBuddyAI/api/visa-requirement/pricing) and choose the free **Basic** plan.
2. Copy your **X-RapidAPI-Key** and add it to the Worker as a **Secret** named `TRAVELBUDDY_KEY`.

It's unofficial information. Check with the country's embassy or immigration site before you book or fly.

## 11. Forwarded booking emails (CloudMailin)

This needs the database from step 7.

1. Make a long random token. On a Mac, this puts one on your clipboard: `openssl rand -hex 24 | pbcopy`. Add it to the
   Worker as a **Secret** named `MAIL_TOKEN` (at least 16 characters), and keep a copy in your password manager.
2. Sign up at [cloudmailin.com](https://www.cloudmailin.com). It gives you an address that ends in `cloudmailin.net`.
3. Set the address's target to `https://tripsextant-keys.YOUR-NAME.workers.dev/mail/in` with the format
   **JSON (Normalized)**.
4. In the address's authorization settings, add an **Authorization** header with the same token.
5. Add the CloudMailin address to the Worker as a **Secret** named `MAIL_ADDRESS`, so the app can show it to you.

Forward a booking to that address and it waits on the Tickets tab until you add it to a trip or delete it. The free plan
takes emails up to 512 KB, so one with a big PDF may not arrive: use **Import a ticket** for those.

---

## Keeping it safe

- Keys live only as Worker secrets. Never paste them into Tripsextant, a note, or this repository.
- The Worker answers only requests from `https://bycre8tion.github.io` that carry your passcode,
  and allows each visitor 90 requests a minute. Only opening and adding to a shared cost group
  (`/g/get` and `/g/op`) works without the passcode, and only with the group's secret link. Making a
  group needs the passcode. `/mail/in` takes emails only with your `MAIL_TOKEN`.
- If you think your passcode has leaked, change `APP_TOKEN` in Cloudflare and type the new one into
  Tripsextant. The old one stops working at once.
- Google's daily limits and budget alert from step 3 are the real cost cap.
- Keep `BANK_KEY` secret like `APP_TOKEN`. Someone would need your passcode and `BANK_KEY` and a
  copy of your browser's data to read your bank purchases. To cut a bank off at once, click **Remove**
  next to it, or remove it in your bank's or Plaid's ([my.plaid.com](https://my.plaid.com)) settings.
- To use the Worker from another address (for example while testing on your own computer), add a
  plain variable `ALLOWED_ORIGINS` with every allowed address, separated by commas, including
  `https://bycre8tion.github.io`.

## What the Worker sends where

- **Google Places:** a place's name and rough map location to find it, then its place ID for details
  and photo names for photos. Short Google Maps links (maps.app.goo.gl) you paste are opened to read
  the place's name and location; your keys are never sent with them.
- **Google Routes:** the map coordinates (not names) of a day's stops, for walking and for driving.
- **Google Maps JavaScript API:** only the browser key is handed to the app. The map then loads
  straight from Google, which sees the map area you're looking at.
- **Viator:** an activity's name and its city.
- **FlightAware:** a flight number and date.
- **SerpApi:** airports, dates, cabin, stops, number of travellers and currency. For hotels: the place, dates and number of guests.
- **Plaid:** your Plaid keys, plus the locked bank connection your browser sends, unlocked here
  with `BANK_KEY`. Plaid answers with your purchases. The Worker passes on only each purchase's date,
  amount, currency, merchant name, category, city, region, country, map location, whether it's
  pending, and the account's name and type. Account numbers (including the last 4 digits), balances,
  street addresses and owner names are dropped here and never reach your browser.

- **Unsplash:** the name of a place or activity, and which photo you used.
- **Ticketmaster:** a stop's map coordinates and the dates you're there.
- **Travel Buddy (through RapidAPI):** your passport's country and the country you're going to. Nothing else.
- **CloudMailin** sends the Worker the emails you forward. CloudMailin sees them too.

What the Worker stores, in your own Cloudflare D1 database:

- **Shared cost groups:** the group's name, the names people type, the costs and who paid.
- **Forwarded emails:** the sender, subject, text and the names of attached files. Card numbers are blanked out and files
  are not kept. An email is deleted when you delete it in the app, or after 60 days.

It keeps no log. It also keeps a short cache: Viator, Unsplash and visa answers for 24 hours, events for 1 hour and
flight status for 5 minutes.

## Hotels without a key

`/h/list` and `/h/rates` need no key. They pass a Tripadvisor place number, a hotel number and dates to Xotelo (free, Tripadvisor data) and send back names, photos, ratings and nightly prices per site. For testing only.

## Shared cost groups

The routes `/g/new`, `/g/get` and `/g/op` keep the shared cost groups from the Friends page in the D1 database bound as `DB` (step 7). Without it `/status` says `groups: false`. Only `/g/new` asks for the passcode. For the other two the secret half of the link is the lock, so a group can only be opened by people who got the link.
