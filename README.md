# Ground Control — Cash Converters Greenstone · Southgate · Elgin

A private recruitment dashboard for the store owner. It tracks every CV, where it came from,
the candidate's POPIA consent, the checks that prove the CV is true (ID, right to work,
qualifications, employment history, references, criminal and credit checks), and an audit log.

- **No running costs:** no AI, no paid APIs and no third-party services. Everything runs on Hostinger Premium and her own Gmail.
- **Front end:** React + Vite, styled with the cashconverters.co.za tokens (Geist font, maroon `#8b2232`, gold `#eaaa00`), with light and dark themes and a mobile layout.
- **Back end:** a small PHP + MySQL API in `public/api/`. Runs on Hostinger Premium shared hosting with no Node server.
- **Standalone:** no connection to cashconverters.co.za. The only link is the visual style and the store details.

## Features

| Area | What it does |
|---|---|
| Overview | KPIs, a card per store, pipeline counts, candidates by source, hires by source, items that need attention |
| Candidates | Search (also from the yellow header bar) and filter by stage or source; each row shows its verification progress and its most urgent issue |
| Candidate profile | Stage changes (a reason is required when rejecting), a 7-point verification checklist with legal notes, document uploads with a SHA-256 fingerprint, notes and a timeline |
| Location & travel | Home area (suburb only), how they get to work, commute time and cost, early/late shifts, availability, licence and other stores they'd work at. Flags late closing for people using taxis or buses, transport costing 20% or more of the pay, commutes of 60+ minutes and missing licences |
| Truth checks | SA ID numbers are validated (check digit, date of birth, citizenship). Duplicate ID numbers, emails and phone numbers are flagged, and the same ID under a different name is flagged as possible fraud |
| Vacancies | Roles per store with pay, shift hours, weekends and licence requirements, a ready-to-post advert that includes the POPIA notice, and delete (only when nobody has applied) |
| Reports | Period filter; applications and hires per month; source effectiveness (hire rate, median days to hire); store comparison; reasons candidates were unsuccessful; travel breakdown; verification results; print / save as PDF |
| Exports | CSV files (Excel-safe): anonymised candidates, candidates with personal info (owner only, with a warning), source report, store report, vacancies, audit log. Every export is written to the audit log |
| Stores | Add, edit, archive or restore, and delete (only when empty) |
| Logins | Owner and store-manager roles. Add, edit, reset password, disable or delete |
| Compliance | Missing consent, retention period over, offers made before checks were done, and the full audit log |
| POPIA rights | Export everything held on a candidate as JSON, purge their personal data, or delete a record entered by mistake |
| CV inbox | Emailed CVs become candidates with a rule-based first review; the email moves to Bin; **Not a CV** returns it |
| Employees | Staff list, probation and regular reviews with scores, review-due flags, Excel import of existing records, export |
| Installable app | Works as an app on her laptop and phone (PWA), with no app store and no cost |
| Storage | Usage meter with a 50% archive point; archive older CVs to a laptop folder with fingerprint checks |
| Pay day | Review pay, add bonuses/incentives/expenses/deductions, pay each person or everyone with copy buttons, bank file, pay summaries |
| Reminders & monthly report | Pay-day and month-end reminders (bell + Gmail); monthly report built automatically and emailed as Excel |
| My desk | Resizable bento widgets: calendar (phone-syncable), daily KJV verse, notebook; verse corner bottom-right |
| Appearance | Cash Converters theme (grey strip, yellow header, grey sidebar) or plain accent colours; light, dark or match device; a brightness slider |

## Roles & security

Everyone works in the same dashboard and sees only what their job needs. The server checks every action against the role, so hiding a button is never the only protection.

| Role | Who | Can | Cannot |
|---|---|---|---|
| **IT support (admin)** | Wesley | Logins (including other admins), stores, the **System** page (health checks, maintenance, cron job), security log | See CVs, candidates, staff records, reviews or pay |
| **Owner** | The store owner | Everything, all stores: hiring, staff, reviews, pay day, reports, Gmail, settings, full audit log | Add or change an admin login (she can **switch one off** in an emergency) |
| **Area manager** | Runs several stores | Candidates, vacancies, staff and reviews of the stores ticked for them | Pay, settings, other stores, export/delete personal data |
| **Store manager** | Runs one store | The same, for their store | The same |
| **Store assistant** | Front counter | Add walk-in CVs, notes and documents for their store | Move candidates on, run checks, see staff |
| **Payroll / bookkeeper** | Does the salaries | Pay day, bank details, bank file and monthly reports, all stores | CVs, reviews, HR notes, settings |

Only an admin sees the option to add another admin. There is always at least one active admin and one owner, and nobody can change their own role.

Other protections:
- Passwords are hashed.
- Login is limited to 5 attempts per 15 minutes.
- **Forgot password:** the sign-in page emails an 8-digit code (from the Gmail connected in Settings). The code works once, for 15 minutes, allows 5 tries, and is stored hashed. The answer is the same whether or not the email has a login. A reset also switches off PIN unlock on every phone.
- Every write requires a custom header, which blocks cross-site request forgery.
- Sessions time out after 8 hours, and a disabled login is signed out on its next click.
- Uploads are checked by their real file type, not just the extension, and stored privately.
- Server-side guards: there is always one active owner, a store with records can only be archived (not deleted), and a vacancy with applicants can only be closed.

**What's safe to delete:**
- **Stores:** archive by default. Delete only works on an empty store.
- **Vacancies:** close them. Delete only works when nobody has applied.
- **Candidates:** purge after the retention period. Delete is only for records entered by mistake.
- **Logins:** disable them. Delete only if you also want their name dropped from the history.
- **Notes and history:** these are append-only, because they are the audit trail.

## CV inbox: collect CVs from Gmail automatically

Every 15 minutes the server checks her Gmail for emails with a PDF or Word attachment that look like job applications. For each one it:

1. Reads the CV on the server (PDF and Word text; no AI and no outside service). It pulls out the phone number, a valid SA ID number, matric, driver's licence and years of experience, and works out the role and store from the subject or text.
2. Creates the candidate with a **first review score (0–100)** and lists what it found and what's missing. The score is a sorting aid; she makes every decision.
3. Moves the email out of her inbox. By default it goes to **Bin**, which Gmail empties after 30 days.
4. **Not a CV** on a candidate puts the email back in her inbox and removes the record. That email is never imported again.

Invoices, chats, auto-replies and bounces are left alone.

**Setup (free, about 5 minutes):**
1. On her Google account, turn on 2-Step Verification.
2. Go to `myaccount.google.com/apppasswords` and create one called "Ground Control".
3. In the dashboard, go to **Settings → CV inbox**, paste her Gmail address and the 16-letter app password, then click Save and **Test connection**.
4. On Hostinger, go to hPanel → **Advanced → Cron Jobs** and add a custom job that runs every 15 minutes:
   ```
   /usr/bin/php /home/<user>/domains/<your-domain>/public_html/<folder>/api/cron.php
   ```

Her real Gmail password is never used. The app password is stored encrypted (libsodium) with a key kept in the private storage folder. Deleting the app password in Google cuts off access immediately.

Optionally, the app can reply to each applicant with "CV received" and the POPIA notice, sent from her Gmail using the same app password.

## Employees & reviews
- **From hires:** hiring a candidate creates an employee record automatically, on probation.
- **Reviews:** six areas scored 1–5 (attendance, customer service, sales, accuracy, procedures, teamwork), plus strengths, areas to improve, goals and the next review date. The probation review is due at 3 months, then every 6 months (configurable). Overdue reviews are flagged.
- **Import from Excel:** reads .xlsx or CSV in the browser with a built-in reader (no library). It finds the heading row and suggests column matches. It handles "Surname, Name", Excel date cells, day-first dates and branch names, and checks ID numbers. Old review dates, ratings (1–5, out of 10, or %) and comments come in as past reviews. People already in the dashboard are matched by ID number, employee number or name.
- **Export to Excel:** a CSV of the staff list, logged in the audit log.

## Install it as an app (laptop and phone)
Once it's live on her domain with HTTPS:
- **Laptop (Edge or Chrome):** click the install icon in the address bar, then "Install Ground Control".
- **Android (Chrome):** menu, then "Install app" or "Add to Home screen".
- **iPhone (Safari):** Share, then "Add to Home Screen".

The app shell is cached so it opens instantly. Candidate data is never cached on the device.

## Storage & archive to laptop
**Settings → Storage** shows how much of the space set aside for the dashboard is used. The default is 10 GB of the 100 GB Hostinger Premium includes. Past the **50%** archive point, Overview shows a warning.

To archive, use the installed app on her laptop (Edge or Chrome):
1. Click **Choose backup folder** once.
2. Click **Archive to laptop now**.

Each older CV is saved into `Ground Control archive/<Store>/<Candidate>/`, then read back and checked against its SHA-256 fingerprint. Only verified files are deleted from the server. An index CSV is written alongside them. On other browsers she gets a ZIP download, and files are deleted only after she confirms she has saved it.

## Hostinger requirements
PHP 8.2+ with `pdo_mysql`, `fileinfo`, `mbstring`, `sodium`, `zip` and `openssl`. All are on by default on Hostinger. Outgoing connections to `imap.gmail.com:993` (and `smtp.gmail.com:465` if replies are on) are allowed on Premium.

**Before launch:** the database layout is final for v1. If you installed an earlier test copy, delete its tables (or create a fresh database) and run `install.php` again.

## Pay day
- **Pay details:** each employee has a pay rate (monthly, weekly or hourly) and bank details. The account number is encrypted on the server. The browser only ever sees the last 4 digits, and the full number needs her password; every reveal is logged.
- **Review:** add bonuses, incentives (with quick picks such as "Employee of the month" and "Sales target reached"), commission, overtime and expense refunds.
  - Deductions and advance repayments need a note of the employee's **written agreement** (BCEA s34).
  - PAYE and UIF can be entered from her accountant's figures. The dashboard does not calculate tax.
- **Pay everyone:** a step-by-step pass through each unpaid person, with the amount, account holder, bank, branch code, account number, type and reference, each with a **Copy** button. There's an **Open my bank** button, and she ticks **I've paid** after each one.
- **Bank file:** a CSV for bulk payments, needing her password and logged. After the upload she can mark everyone paid at once.
- **Records:** a paid line is locked, and **Undo** is available. Each paid person gets a printable **pay summary** (BCEA s33 requires a written pay statement).
- **Pay date:** moves to the previous working day if it falls on a weekend or SA public holiday.
- **Money moves only in her own banking.** Paying straight from the website would need a paid bank integration.

## Reminders & monthly report (no cost)
**System → Reminders & cron job** (IT support) shows whether Hostinger is running `api/cron.php`: Running, Late or Not set up, based on a heartbeat the script writes every run. It also shows the exact command to paste with a Copy button, and the pay day and reminder values the job will use.
- **Apply reminders** sends anything that is due now, e.g. after the pay day was changed.
- The **sync** button re-checks the job. If `cron.php` is missing or was changed, it restores the original.
- Safety net: while the cron job isn't running, reminders are applied when someone opens the dashboard (at most every 30 minutes).

The cron job also runs these, each once only:
- **Pay-day reminder** a few days before, and on the day.
- **"Report coming"** notice near month end.
- **Monthly report** created automatically on the last day of the month from 18:00. If that's missed, it's created on the 1st to 5th of the next month.
- **Overdue reviews** every Monday.

Each appears under the bell. If Gmail is connected, it's also emailed to her own Gmail using the same app password; the monthly report arrives as an attached CSV that opens in Excel. Reports contain no ID or bank numbers. They're listed under **Reports → Monthly reports**.

## My desk (Overview)
A bento grid of widgets she can add, remove, drag to reorder and resize from the corner (or with arrow buttons). The layout is saved per user, so laptop and phone match.
- **Calendar:** month view and agenda with her meetings, plus pay days, report days, review due dates, closing dates, SA public holidays and church days. There's a full **Calendar** page too.
  - **"See it on your phone"** gives a private calendar link (`api/ics.php?t=…`) she adds once to Google Calendar, Samsung or iPhone.
- **Daily verse:** King James Version, built in (public domain, so no internet or cost). It's chosen for the day:
  - SA public holidays (including "observed" Mondays)
  - Palm Sunday, Good Friday, Easter, Ascension, Pentecost, Advent, Christmas Eve and Day
  - Mother's Day and Father's Day
  - pay day, month end, the first of the month, Sundays and Mondays
  - her birthday (set under Settings)

  Otherwise it rotates daily. A small verse card also sits in the **bottom-right corner**; it can be minimised or switched off.
- **Notebook:** quick notes that save as she types, with pinning and colours, synced between devices.

## Made for non-technical users
- **Connect Gmail** in 3 steps: type the address, open Google's page with one button, paste the 16 letters. No server names.
- **Excel:** choose a file, or paste a **link** to Google Sheets, OneDrive, SharePoint or Dropbox (shared as "Anyone with the link can view"). The link is remembered for **Sync again**.
  - The server only contacts those sites, including after redirects.
- A **Getting started** checklist on Overview: connect Gmail, import staff, set up pay day, install the app, choose a backup folder.
- **Free cloud storage:** for archiving, she picks a folder inside **OneDrive** (5 GB free) or **Google Drive** (15 GB free). Archived CVs then sync to the cloud automatically, and OneDrive's "Free up space" keeps them cloud-only.

## Easy on every screen
- **Nothing hidden behind "…"**
  - Names and labels wrap onto a second line.
  - Long descriptions get a **more** link.
  - Tapping a chart bar, calendar entry or calendar day opens a details panel (it slides up on phones), so nothing depends on hovering.
- **Phones**
  - Tables become stacked cards with labels; nothing scrolls sideways.
  - Forms open full screen with the buttons always visible.
  - Every button is at least 44 px on touch screens.
  - Text inputs are 16 px so iPhones don't zoom in.
- **Text size:** Normal, Large or Extra large (Settings → Appearance), alongside light/dark and brightness.
- **Help**
  - A short **guided tour** on the first visit; it can be run again from Settings.
  - A **?** on each main section explains it in plain words. The wording lives in `src/help.js`.
- **Undo instead of "Are you sure?"** for small actions: deleting a note, event, file or pay adjustment, moving a candidate's stage, marking someone paid, removing a widget. Serious actions still ask for the password.
- **Offline notice** when the signal drops.
- **Quick PIN unlock** (Settings), per device:
  - The phone keeps a long random key and the server stores only its fingerprint plus a hashed PIN.
  - Easy PINs are refused, and 5 wrong tries switch the PIN off.
  - Lost phone? Remove it in Settings.
  - **Lock** in the sidebar closes the app until the PIN is entered.
- **Desk widgets** grow to fit on phones; on computers the **⤢** button opens any widget full size.

## Job boards & the Apply page
- **Apply page** (`apply.html`, public):
  - Lists open jobs. Applicants upload a CV, answer the travel questions and give POPIA consent.
  - The application lands in Candidates with the automatic review, and a notification appears.
  - Spam guards: a hidden trap field, a minimum fill-in time (8 s, signed token), at most 5 applications per hour per address, real file-type checks.
  - It can be switched off in Settings.
- **Advertise** (Vacancies → Advertise) gives each job:
  - a link per channel (`apply.html?job=12&src=indeed`), so the source is recorded automatically
  - share buttons for WhatsApp, Facebook and LinkedIn
  - "Open" buttons for Indeed, SA Youth, ESSA, Gumtree, PNet, Careers24 and CareerJunction
- **Job-board emails:** applications emailed by Indeed, LinkedIn, PNet, Careers24, CareerJunction, Gumtree or SA Youth are recognised by the Gmail import.
  - The board is set as the source, and names like "X via LinkedIn" are cleaned up.
  - If the CV is only a link on the board, the candidate is still created, with that link saved in the notes. Unsubscribe/settings links are ignored, and so are job alerts.
- **No direct LinkedIn/Indeed connection:** they only offer that to paid hiring-software partners, so it isn't possible on a free self-hosted setup.

## Local preview

```bash
npm install
npm run dev        # http://localhost:5173 — runs in DEMO MODE with sample data
```

Demo mode starts on its own whenever the PHP API can't be reached. It keeps fictional data in the browser only, so it's safe to show the owner before anything is hosted.

To test the real API locally, install PHP 8.1+ with `pdo_sqlite`, then:
```bash
cp public/api/config.sample.php public/api/config.php   # set db_driver to 'sqlite'
php -S localhost:8080 -t public                          # then open http://localhost:8080/api/install.php once
npm run dev                                              # /api is proxied to :8080
```

## Windows app (runs on the PC, no hosting)

Download **GroundControl.exe** from the [desktop release](https://github.com/WesleySibz/cc-recruit-dashboard/releases/tag/desktop) and double-click it. It carries its own PHP and database, starts the dashboard on that PC at `http://127.0.0.1:47821` and opens it in the browser. Nothing to install first.

- **First start** opens the setup page: create the store owner's login there (the IT support login is added automatically). The setup page removes itself afterwards.
- **Keep the black window open** (minimise it) while you use the dashboard. Closing it stops Ground Control.
- **Your data** lives in `%LOCALAPPDATA%\GroundControl\data` (database, CVs, logs). A copy of the database is saved every day in `data\backups` (last 14 days). To move to another PC, copy that `data` folder across.
- **Scheduled jobs** (CV inbox, reminders) run every 15 minutes while the app is open; no cron job needed.
- **Limits:** the dashboard and the Apply page are only reachable on that PC. Phones and other computers need the Hostinger version below.
- **Updating:** download the new .exe and run it; your data is kept.

Built and tested on Windows by `.github/workflows/desktop.yml` on every push to `main`. To build it yourself: `PHP_DIR=<unzipped Windows PHP 8.3 NTS x64, plus vcruntime140.dll and cacert.pem> node desktop/build.mjs` (needs Node and Go).

## Deploy to Hostinger Premium

1. **Subdomain:** In hPanel go to **Domains → Subdomains** and create e.g. `recruit.yourdomain.co.za`. Then go to **Security → SSL** and make sure SSL is active. HTTPS is required: it protects CVs in transit, and the login cookie is marked secure.
2. **PHP version:** In **Advanced → PHP Configuration**, choose PHP 8.2 or newer.
3. **Database:** In **Databases → MySQL Databases**, create a database and user and note the name, user and password.
4. **Build:** Run `npm run package`. This creates `ground-control-upload.zip` and strips out local test files.
5. **Upload:** In **Files → File Manager**, open the subdomain's folder (e.g. `domains/yourdomain.co.za/public_html/recruit`). Upload the zip and choose **Extract**.
6. **Configure:** Copy `api/config.sample.php` to `api/config.php` and fill in the MySQL details.
   - Recommended: create a folder **outside** public_html (e.g. `/home/u123456789/recruit_files`) and set `storage_dir` to that path. CVs are then never inside the website folder at all.
7. **Install:** Visit `https://recruit.yourdomain.co.za/api/install.php`. It creates the IT support login (wesley.sibanyoni@gmail.com, with the password set in advance; only a one-way hash of it is in the file) and, optionally, the owner's login.
8. **Delete `api/install.php`** in File Manager.
9. **Test:** Visit `https://recruit.yourdomain.co.za/api/storage/` and `/api/config.php`. Both must show **403 Forbidden**.
10. **Cron job:** Sign in as IT support → **System**. Copy the command under *Reminders & cron job*, add it in hPanel → **Advanced → Cron Jobs** (every 15 minutes), then press the sync button until it says **Running**.
11. **Health:** Fix anything the System page marks *Fix* or *Check*. Then change your password once (Settings).

To update later, run `npm run package` again and re-upload. Your `config.php` and uploaded files are not in the zip, so they stay untouched.

### Backups
In hPanel, turn on **Backups** for both the files and the database. If `storage_dir` is outside public_html, check that your backup covers that folder too.

## Before real candidate data goes in

- The owner (or her franchise's Information Officer) should approve the consent wording and the retention period. Use a signed paper consent form for walk-in CVs and upload it under Documents.
- The legal notes in the app are practical guidance, **not legal advice**.
- Give every person their own login with the smallest role that fits (see Roles). Never share logins, so the audit log stays meaningful.

## Later: connecting to cashconverters.co.za

The current site is a Next.js + Saleor store run by Cash Converters head office, and its careers page currently tells applicants to email. If head office approves, options would be:
1. A "Apply at Greenstone / Southgate / Elgin" link from the store pages to a public apply form added to this app. The form would need its own consent step and spam protection.
2. Forwarding the careers mailbox for her stores into the app.

Neither is built yet. Both need head office permission first.
