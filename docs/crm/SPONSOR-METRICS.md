# Sponsor and partner numbers: a plain-language guide

For Christian. This explains every number in the CRM's sponsor kit (`crm_sponsor_kit`), what it means, why a sponsor
cares, how it is worked out, and what Cueory cannot see yet. Nothing here is applied or built until you approve the
pull request; the screens come from a separate branch.

## The rules the numbers follow

- **Counts and shares only.** No name, email, account, address or single student ever appears. Cueory stores only email,
  display name, onboarding answers and study progress (CLAUDE.md rule 2), and the kit only counts that.
- **No group under 10.** Any group with fewer than 10 people (or 10 visits or page views) is folded into "Other". A
  figure about people with fewer than 10 people behind it is hidden and shown as "not enough yet". If "Other" would
  itself be under 10, it also takes in the smallest named group, so no small group ever stands alone.
- **No outside trackers, no ad network.** Sponsorship is first-party (the sponsor's message sits on Cueory's own pages),
  contextual (matched to the page, not to a person) and aggregate-only (you report totals). Nothing is added that
  follows people across sites.
- **No cost.** Everything uses the free Cloudflare, Kit and Supabase plans already in use.
- **Honest labels.** Every number says what it means and whether it is an estimate.

## What works today, and what does not

| Source | Today |
| --- | --- |
| Visits and page views (Cloudflare Web Analytics) | The beacon is on the site. **No job in the repository pulls the numbers into the CRM yet**, so these are 0 until that job is built (PLAN.md section 2; the dataset name still needs a test query). |
| Launch-list size and new sign-ups (Kit) | Same: the table exists, **the daily pull is not built**. Needs your Kit API key (PLAN.md step 4). |
| Accounts and study numbers | The tables exist, but **public accounts are closed**, so these are 0 until accounts open. |
| Flags | Live in the database. |

So today the kit would show nothing. It is built and tested so that the moment the pulls run and accounts open, the
numbers appear, already safe to share.

## Each number

| Number | What it means | Why a sponsor cares | How it is computed |
| --- | --- | --- | --- |
| **Visits** (30 or 90 days) | Times people arrived from another website or by typing the address. Cloudflare's definition: "A page view that originated from a different website or direct link. Cloudflare checks where the HTTP referer does not match the hostname. One visit can consist of multiple page views." | The size of the audience reached, in the unit Cloudflare itself reports. | Sum of daily visit counts pulled from Cloudflare. Trend compares with the equal period before. |
| **Page views** | Cloudflare's definition: "A successful HTTP response with a content-type of HTML." | How often a sponsor message on a page would be shown. | Sum of daily page-view counts from Cloudflare. |
| **Unique visitors** | **Not available.** Cloudflare Web Analytics has no such number (it does not follow individual people). | Advertisers often ask for it. Say "visits" and "page views" instead, and do not guess. | Not computed. |
| **Accounts, and account growth** | Students with an account, and how much bigger that group is than 30 or 90 days ago. | Size and momentum of a registered audience. | Count of accounts. Growth counts accounts that still exist, so deleted accounts make it read slightly low (labelled estimate). |
| **Launch list size and growth** | People who joined the email list, and how fast. | A first-party channel a sponsor could reach by name in your own newsletter. | Kit totals pulled once a day. Growth is against the total at the start of the period. |
| **Active learners** | Students who studied on at least one day in the period. | Real use, not just visits. | Distinct accounts with a study event, a checked answer or a study day in the period. Only a count leaves the database. |
| **Engaged learners** | Active learners who studied on two or more different days. | Separates one-off visitors from people building a habit. | Accounts with 2 or more active days in the period. |
| **Sessions per learner per week** | How many separate sittings a week the average student has. | Frequency of exposure to a sponsor. | A sitting is a run of study events with no gap of 30 minutes or more, divided by learners and weeks. **Estimate**: events carry the student's device clock. |
| **Return rate** | Of students whose first study day was at least a week before the period ended, the share who studied again later. | Loyalty: sponsors prefer an audience that comes back. | Cohort of such students; the share with any later active day. Hidden under 10 in the cohort. |
| **Content areas** | Which course modules (by learners) and which site sections (by page views: home, learn, games, anatomy lab, other) get the attention. | Contextual fit, for example a sponsor of study supplies on med-surg pages. | Learners per module from lesson progress; page views per section from Cloudflare path counts. Shares, small groups folded. |
| **Geography and device** | Countries and device types (mobile, desktop) of visits. | Where the audience is and how it reads (mostly phones). | Cloudflare country and device-type dimensions, summed over the period. |
| **Inventory** | Page views per day on each group of pages where a sponsor slot could sit, and game page views per day. | The honest answer to "how many times would my message be shown?" | Page views per section divided by days. Game page views stand in for plays (an estimate, see below). |
| **Data quality** | Dates covered, days with data, number of learners behind the study numbers, last successful pull per source, and a list of what is estimated. | Lets you say exactly how solid each figure is. | Read from the stored data and the pull log. |

## Not captured yet, and the smallest privacy-safe step

| Not captured | Why | Smallest privacy-safe step | Needs your approval |
| --- | --- | --- | --- |
| **Unique visitors** | Cloudflare Web Analytics does not provide it. Counting it would need a cookie or fingerprint. | Do not capture. Report visits and page views, with the definitions above. | None. |
| **Daily puzzle, game and anatomy lab plays** | Games keep results on the student's device and never send them (`/privacy`, "Playing daily games"). | Nothing now: the kit uses page views of the game and anatomy pages as a stand-in and labels it an estimate. If real plays are wanted later: a counter that adds 1 to a per-game, per-day total with no account id, no address and no device data stored. | **Yes**: a new database function (database policy change) and `/privacy` wording, see below. |
| **Which campaign a launch-list sign-up came from** | The Kit form sends only the email, and campaign links (`/from/tiktok`) are counted by Cloudflare as visits only. | Compare sign-up spikes against visits by link in the CRM (no new capture). To go further, check Kit's own documentation for a way to tag a subscription with its source before building anything. | Probably yes: `/privacy` says the box sends only the email address. |
| **Sponsor clicks** | There are no sponsor slots yet. | When a slot exists, make the sponsor's link a short first-party address such as `/from/<sponsor>`, counted by Cloudflare like the campaign links (add a line to `src/config/campaigns.ts`). Reports visits through it, nothing about people. | `/privacy` already describes counted campaign links, but see the ads line below. |
| **Time on site / time per lesson** | Only time on a single question is recorded. | Use page views per visit and sessions per learner instead. | None. |
| **Video lesson views** | The YouTube player loads only after a tap and Cueory does not see it. | YouTube's own aggregate analytics for Cueory's channel (viewed by you in YouTube, not stored here). | None. |
| **Who the students are** (year, school, region) | Cueory does not ask. Onboarding answers (course, exam date) are saved on the device only today (`Onboarding.tsx` makes no database call). | Do not capture. Describe the audience as nursing students (fundamentals and med-surg I) from the site's purpose, not from data. If you ever want it: an optional onboarding question stored as a bucketed answer, shown only in groups of 10 or more. | **Yes**: `/privacy` and the account data list. |
| **Anatomy lab use per account** | The browser code calls `save_anatomy_view`, `record_anatomy_misses` and others, but the database files that create their tables were not found in this branch, so I could not verify what is stored. | Check the staging database for those tables before relying on them. | None to check. |
| **Countries, devices etc. for sources not yet pulled** | Needs the daily Cloudflare pull. | Build the pull (PLAN.md): test one query against Cloudflare's GraphQL Analytics API first, as the plan says; the dataset name is not confirmed. | The pull needs a Cloudflare API token from you. |

## `/privacy` wording that would need your approval

I did not change `/privacy`. These lines would become untrue or need a sentence added if the matching step above is taken:

1. **"Cueory does not sell personal information or show ads on its own pages."** (Hosting and visit statistics). A
   sponsor slot is a message from a sponsor on Cueory's own page. Before any slot goes live, this sentence needs
   rewording, for example to say that sponsor messages may appear, are not personalised, and involve no tracking.
2. **"Playing a game does not send your score to Cueory."** and "Nothing leaves your device." (Playing daily games;
   Everything saved on your device). Untrue if a play counter is added.
3. **"The 'get launch updates' email box … sends the email address you type straight to Kit."** Needs a sentence if the
   campaign source is passed along with it.
4. **"Public accounts are closed."** Becomes untrue the day accounts open, which is already a planned change; the
   account and study-progress sections of the page would be revised then.
5. **Messages and supporter notes** (PLAN.md, open question 3): needed before Ko-fi notes are stored.

The sponsor kit itself uses only data `/privacy` already covers: cookieless visit statistics from Cloudflare, and, once
accounts open, counts of study progress.

## What you can honestly tell a sponsor today

Only what the Cloudflare and Kit pulls will show once built: visits, page views, top pages, countries, devices, the
size and growth of the launch list. Learner numbers (active, engaged, return rate) wait for accounts. Always quote the
definitions above and the date range from the data-quality block.
