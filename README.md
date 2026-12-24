# Rugby Coach

A just-for-fun side project I built to help me coach youth and mini rugby. It turns my paper training and match sheets into an installable web app (PWA), lets me draw drills on a tactic board, and saves everything to Google Drive as Word documents.

**Try it:** <https://leobordo.github.io/rugby-coach/> (the interface is in Italian)

## Features

- **Training sessions built from modules**: every session starts with the *Programme* (the list of drills), and you add only the sections you need: attendance by age group, drill observations, session review, errors and causes, self-assessment, strength & conditioning. Sections can be removed and reordered.
- **Match sheets** with large +/− counters for tackles, passes, support and more, and **term plans** that generate pre-filled sessions.
- **Tactic board**: full pitch, half pitch or custom grid; players for two teams, ball, cones, poles, shields; run, pass and kick arrows; freehand and text; undo/redo, resize and rotate; multi-phase plays that can be watched as an animation. Works with touch, mouse and pen.
- **Drill library and squad list** by age group, reusable across sessions. Coaches can hide the age groups they do not coach.
- **Offline first**: data lives on the device (IndexedDB) and a service worker keeps the app working pitch-side without a connection.
- **Google Drive in one tap**: sign in once and a *Rugby Coach* folder is created (or found again). Each sheet is saved as a `.docx` that mirrors the paper original, and app data is kept in a separate *File per l'app* subfolder. Files are updated in place and never duplicated.
- **Multi-device sync**: changes made on another phone or computer arrive automatically. Concurrent edits are merged per item, an open sheet is never overwritten, and conflicting versions are kept as copies instead of being lost. Deletions go to the Drive trash and propagate to every device.
- **Coach groups**: create a group (e.g. "U12 squad"), invite other coaches with a link, and share drills, plans, sessions, matches and the squad list. Invites can be closed, members removed, and changes from other coaches show up with their name. When a teammate adds a drill or a plan, the others get a short notice in the app. A club coordinator can follow the group's plans and sessions in read-only mode, without children's names.
- **Drill market**: a shared catalogue of drills between coaches. Anyone can browse, search and filter it (no sign-in needed) and copy a drill into their own library; coaches publish their own drills with one tap and like the ones they enjoy, and the most liked drills are shown first. The author's Google profile name is shown, the email never is. Only the maintainer can remove drills. The backend is a small Google Apps Script web app ([`market/`](market/README.md)).
- **Share** any sheet or the drill library as a Word document through the phone's share sheet (WhatsApp, email, Drive…), even without Drive connected.
- **Muse agent setup**: **Settings › Agente Muse** copies a one-time activation message and opens Muse. After pasting and sending it once, the coach can ask in plain language for a session composed from market drills, with authors credited. The agent hands the session over with an "Apri in Rugby Coach" link: the app shows it and creates it only after the coach's tap. Works with other assistants too ([`llms.txt`](app/llms.txt)).
- **Ratings and "Ask Muse"**: rate each drill after training with one tap; the app writes the next request for the agent from the last sessions, their ratings and the plan's goals.
- **Designed for phones and for non-technical coaches**: big buttons, plain language, advanced options tucked away. It also adapts to tablets and desktops, where pages sit in a single centred column aligned with the top bar.

## What's new

**1.16.0** — club coordinator
- The group admin can invite the **club coordinator** by email (group page › *Coordinatore del club*) and send a link. The coordinator reads the group's plans, drills and sessions on a new **Coordinamento** page, in read-only mode: no edit, delete or move, at most "make my own copy".
- Sessions reach the coordinator as a copy **without observations, review, notes and squad**, the places where coaches may write children's names; attendance travels only as numbers and drill ratings are kept.
- Read-only holds on Google Drive too: the coordinator gets the "reader" role on 4 files only (group, library, plans and the session copy), never the folder, the squad or the full sheets. While a coordinator is in the group, the invite link stays closed (other coaches are invited by email). The copy is written by the admin's app, so new sessions reach the coordinator after the admin opens the app.

**1.15.1** — small fixes
- Unexpected errors now show a plain Italian sentence instead of the browser's technical (often English) message; the details stay in the console.
- A test checks that the version number matches in `package.json`, the service worker and Settings, so phones always get the update.
- A test covers two coaches of a group saving at the very same moment: the overwritten change comes back on its own at the next round.

**1.15.0** — the app learns from the pitch
- **Com'è andata?** (how did it go?): open a session held today or earlier and rate each drill with one tap (👍 👌 👎); a second tap removes the rating. The sessions list invites the coach to rate the latest session of the week. Ratings sync like the rest of the sheet and are one per drill, shared by the group; when two coaches rate at the same time their ratings are merged instead of creating a conflict copy. Duplicated sessions start unrated and the Word document does not change.
- **✨ Chiedi a Muse** (ask Muse): category, theme, minutes and players; the app writes the request with the last 5 sessions of that age group, their ratings and the goals of the current plan. Squad, notes, observations, reviews, places and opponents are never included. The coach reads and edits the text before copying it, and it works with any assistant.
- The agent guide now covers **U14** (FIR rules) and **U16** (World Rugby U19 scrum limits; the agent must ask the coach about tackle height and lineouts instead of guessing).

**1.14.0** — the agent can write new drills
- When nothing in the market fits, Muse (or another assistant) first adapts a market drill (space, numbers or one rule changed, crediting the original) and only then writes a new one. The guide tells it to copy the style of the most liked drills for that age group, follow the coach's rules for the category (asking for them if unknown) and check safety, space for the players, no long queues and one clear goal.
- New drills travel in the same **"Apri in Rugby Coach"** link, in the app's own format: texts plus the Tactic Board drawing in metres (players, cones, run and pass arrows, phases). The agent never sends pictures: the app draws the thumbnail and the animation itself.
- **Seduta proposta** shows the drawing and rules of each new drill before anything is saved. A link with only new drills (no session) opens **Esercizio proposto** and adds them to the library.
- New drills enter the library marked **"Da provare"** (to try). After trying one on the pitch, **✓ Provato: funziona** removes the mark; publishing to the market stays the coach's choice.
- Everything in the link is untrusted: same limits as the market, drawings cleaned like any imported drawing, at most 5 new drills per link.

**1.13.0** — sessions from an AI agent, free for everyone
- Muse (or any other assistant: ChatGPT, Gemini, Claude…) no longer needs access to the coach's Google Drive. It reads the public drill market and hands the session over with an **"Apri in Rugby Coach"** link.
- Tapping the link opens **Seduta proposta**: drills with authors and minutes, total duration, and **Crea la seduta**. Only then is the session created and the market drills added to the coach's library with their author. Drills no longer in the market are skipped, and the same link does not create the session twice by mistake.
- Everything in the link is treated as untrusted: valid dates, known age groups, well-formed market ids, short names, 1–240 minutes, at most 15 drills.
- New **`llms.txt`** guide for agents (market address, fields, link format). The activation message is simpler and points to it.
- Market server: light versions for agents (`thumbs=0` on the list, `drawing=0` on a drill) without pictures, and the light list is cached for 10 minutes. **Server update recommended** (paste the new `market/core.gs` and `market/Code.gs`, new version, same URL); until then agents still work, with heavier answers.
- The AI runs on each coach's own assistant, so the app keeps costing nothing however many coaches use it.

**1.12.1** — easier on phones
- Tactic Board: the field turns to whichever direction makes it biggest (vertical on a phone held upright); a stray "null" under the field is gone.
- Training sheet: categories and place fold into one line, so the programme is visible straight away.
- The yellow "save to Drive" button is smaller and covers less of the sheet; the ✕ (remove) buttons sit further from ↑ ↓.
- No more cut-off text in the match sheet ("Contro") and in the search fields; "+ Nuovo allenamento" and "Cerca" fit on one line.

**1.12.0** — likes in the drill market
- Every market drill has a **♡ heart** with its number of likes, on the card and on the drill page. One tap adds the coach's like, another removes it; one like per coach per drill. The first tap opens the market's name-and-email Google sign-in, inside the tap.
- The market now shows the **most liked drills first** by default; **Ordina › Più recenti** brings back newest first.
- Likes are stored privately next to the catalogue (`mipiace.json`): only the counts are public, never who liked what. Removing a drill also removes its likes. Daily limit of 300 like changes per coach.
- **Server update needed**: paste the new `market/core.gs` and `market/Code.gs` into the Apps Script project and deploy a new version (same URL). Until then the app shows 0 likes and a plain error when tapping the heart.

**1.11.1** — better Muse sessions
- The activation message now makes Muse ask for the **number of players expected** before proposing anything, and pick or adapt drills for that number.
- Every session follows a fixed **progression**: at least one handling/passing drill (unless that is the theme), two or three drills on the theme from simple to hard (each with what changes from the previous one), and a final game-like drill or a match.
- Each proposed drill is easy to recognise: name and author, one line with format, space and equipment, and a direct link that opens it in the app with the drawing and animation.
- The message asks Muse to save the procedure as a skill once and for all. On Android, **Apri Muse** opens the Muse app directly (the website if the app is not installed).
- On narrow phones with wider fonts, the session date ("Allenamento del") wraps below its label instead of making the page scroll sideways.
- Tests: the browser tests run in CI on every push and pull request, and the squad-list test no longer types into a page that is about to be redrawn.

**1.11.0** — Muse agent setup
- New **Impostazioni › Agente Muse** card with a big **"✨ Attiva agente Muse"** button. One tap copies the activation message and opens Muse; the coach pastes and sends it once, then can ask for sessions in plain language, for example "Fammi la seduta U12 di martedì su difesa e salita, 90 minuti, usando gli esercizi del market".
- The activation message tells the coach's Muse to save the procedure as a personal skill, connect Google Drive with the same account used in Rugby Coach, compose sessions from market drills by keywords, category, duration, objectives and progression, credit every author, show the proposal before writing, and save to Drive only after explicit approval with backup, version checks, merging and post-write verification.
- If copying is not available, the card shows the message in a selectable text box with simple instructions and a separate **Apri Muse** link. No sync, Drive, group or market-server behaviour changes.

**1.10.0** — drill market
- New **🌍 Market** tab in the library: drills published by other coaches as cards (drawing, name, age groups, duration, author, date), with search, age-group filter and "show more". Opening a drill shows every field, the read-only drawing and "▶ Guarda" (watch) for multi-phase plays.
- **"+ Aggiungi alla mia libreria"** (add to my library) makes a local copy with a new id, marked "Dal market · di <author>"; adding the same drill twice is not possible. The copy is a normal drill: it can be edited, used in sessions and saved to Drive.
- **"Pubblica nel market"** (publish) from a drill's "⋯" menu: preview, clear rules (visible to every coach with your name; no children's names; only drills you can share), Google sign-in inside the tap when needed, small thumbnail generated on the device. Published drills are marked so they are not published twice by mistake ("publish again as new" only on request). Server errors are explained in plain Italian.
- The maintainer sees "Elimina dal market" (remove from market) on every drill; the server enforces it.
- **1.10.1**: the market gets its own Google sign-in with only `openid email profile` (name and email): the Drive access token, which can read the app's files, is never sent to the market, and the market token lives only for the session. The list thumbnail is now ~160 px and under 16,000 characters. The sample-data migration no longer trashes anything on Drive: an untouched sample's files are trashed only after a sync confirms that Drive still holds the untouched version, so a sample edited on another device always survives.
- **1.10.2**: a drill copied from the market can't be republished unchanged (the app offers "open in market" instead); once edited, it is published as a **variant** that credits the original ("Variante di «title» di author"). The credit is filled in by the server from its own catalogue, never by the app.
- Everything coming from the market is treated as untrusted: text only through text nodes, thumbnails only as PNG/JPEG/WebP data URLs, drawings always sanitised; requests time out and nothing is requested while offline.
- **No more preloaded sample drills and plan.** On update, sample items never edited by the user are removed from the device (and their Drive files go to the trash); samples the user had edited stay. The removal markers carry the samples' fixed date, so an edited copy on another device always wins and is kept.

**1.9.1** — joining a group from a phone
- Opening a group link with the same Google account that created the group (for example on your phone after creating it on the computer) now joins straight away, without the Google file window.
- Other coaches can pick the group files one at a time: on phones Google's window does not allow selecting several files together, so after each pick the app shows "Apri i file che mancano (n)" (open the missing files) with only the files still needed. Coaches who already picked the files once rejoin directly.

**1.9.0** — squad list on phones and "my age groups"
- The squad list shows only the shirt number (if any) and the name. Tapping a name opens its fields below the row (name, number, age group, group) with "✓ Fine" (done); the "⋯" menu offers Edit and Delete. No more broken rows on phones.
- New **Impostazioni › Le mie categorie** (my age groups): pick the age groups you coach and the others disappear from the squad tabs, the filters, the category buttons, the attendance rows and the lists (sessions, matches, plans, drills). Nothing is deleted: a short note under the list says how many items are hidden, with a link to change the choice. Items without an age group are always shown; values already used by a sheet never disappear from its choices. The setting is per device.

**1.8.0** — read mode
- Tapping a session, match, plan or library drill now opens a clean **read-only page**: no input fields, only what was written, empty sections hidden, big readable text, animated drawings. On phones the match numbers become one card per row.
- "✎ Modifica" (edit) opens the editing page; "✓ Fine" (done) and "← Indietro" (back) return to the read page. New items open directly in edit mode.
- The "⋯" menu of every card (in the lists and on the read page) always offers Edit and Delete; library drills now have it too.
- The read page refreshes by itself when the item changes on another device or in a group.

**1.7.0** — animated plays on the tactic board
- A drawing can now have up to 8 **phases**: tap "+ Fase", drag the players to where they go next, and repeat. In each phase a faded copy and a dotted trail show where the players were in the previous one.
- "▶ Guarda" (watch) animates the play inside the board editor, with smooth movement from one phase to the next.
- Arrows, freehand lines and text stay the same in every phase. Drawings without phases are unchanged, and the thumbnail and Word document show phase 1.

**1.7.1** — animated GIF of the play
- When a drawing with phases is saved, the app builds an animated GIF of the play and shows it wherever the drawing appears: in the session sheet, in the drill library and in the "from library" picker. With "reduce motion" turned on, the still image is shown instead.
- The GIF also goes into the Word document. Word on a computer plays it; print, PDF and apps without animation support show the first phase.
- "Scarica animazione" (download animation) in the board editor saves the GIF to share it on WhatsApp or by email.
- The GIF encoder is a small dependency-free module (`app/js/board/gif.js`): one shared palette and, after the first frame, only the area that changes. A typical play weighs 10–30 KB (hard limit 350 KB, retried at a smaller size).

**1.6.3** — desktop layout
- One content width for every page (up to 1360 px), with the logo and menu in the top bar aligned to the same column; no more pages stretched edge to edge on some screens and centred on others.
- Empty-state messages ("no sessions yet", "not found") centred on the page together with their button.
- Drill editor: when there is no drawing yet, the right-hand column shows a large green "Draw" area instead of a small button.
- Smaller fixes: banner buttons no longer wrap, "Search" matches the height of "+ New", the card menu stays on the same line, and the squad list uses several columns.
- The phone layout is unchanged (the new rules only apply above 700 px).

**1.6.2**
- A new training session left empty is discarded when you leave it: it no longer appears in the list or creates useless files on Drive. Sessions that were saved at least once are never discarded.
- Coach groups: in-app notice when a teammate adds a drill or a plan (not on the first sync after joining, not for your own items or for edits).

Installed apps pick up a new version the next time they are opened: a yellow bar offers **"Aggiorna"** (update), or the update applies after closing every window of the app.

## Technical notes

- No build step and no backend: static HTML, CSS and ES modules served by GitHub Pages. Runtime libraries (such as [`docx`](https://github.com/dolanmiu/docx)) are vendored, so nothing is loaded from a CDN.
- Google access uses only the `drive.file` scope, so the app can only see the files it created or the user explicitly picked, and it needs no Google security assessment.
- Sync merges data per item using timestamps and tombstones, checks Drive file versions before each upload, and treats "most recent event wins" consistently for edits versus deletions.
- Groups work within the `drive.file` limits: each group keeps a fixed set of shared data files, and joining coaches select them once with Google Picker.
- Tests: unit tests (`node --test`) plus end-to-end tests in a real browser (Playwright) against a fake Google Drive that enforces the same access rules, covering multiple devices and multiple users.

## Repository structure

```
app/                 static web app published on GitHub Pages
  js/                ES modules: data model, IndexedDB, Drive, sync, groups, tactic board, views
  vendor/            runtime libraries vendored locally
  README.md          in-app help for coaches (Italian)
  privacy.html       privacy notice
docs/
  SETUP_GOOGLE.md    one-time Google Cloud setup (Italian)
  ARCHITETTURA.md    architecture, data model, Drive integration, tests (Italian)
tests/               unit and end-to-end tests
scripts/vendor.mjs   refreshes the libraries in app/vendor/
.github/workflows/   tests and automatic deployment to GitHub Pages
```

## Development

Requires Node.js 20+ and Python 3 (for the local static server).

```bash
npm install
npm run serve      # http://localhost:8080
npm test           # unit tests
npm run e2e        # end-to-end tests, needs Chrome/Chromium (set CHROME=... for a custom path)
```

On Windows, run the tests from Git Bash (the `.docx` tests need `unzip`); `tests/e2e-datafolder.mjs` also needs a GNU `tar` that accepts Windows paths.

To update a runtime library, bump the dependency and run `npm run vendor`.

## Deployment

Every push to `main` runs the tests and, if they pass, publishes the `app/` folder to GitHub Pages through [GitHub Actions](.github/workflows/pages.yml). Bump `VERSION` in `app/sw.js` before a release so installed apps offer the update.

## Google Drive configuration

Already set up: the OAuth Client ID and the Picker API key are in `app/config.js` (both are meant to be public in a web app; the key is restricted to this site and to the Picker API). To run your own copy, follow [`docs/SETUP_GOOGLE.md`](docs/SETUP_GOOGLE.md). Coaches never see any configuration.

## Privacy

Privacy notice: <https://leobordo.github.io/rugby-coach/privacy.html>

All data, including players' names, stays on the user's device and, when connected, in their own Google Drive (and in the shared folder of any group they join). The only exception is the drill market, which receives just the drills a coach chooses to publish (shown with the author's Google profile name; the email is kept privately by the maintainer for abuse limits and removal requests). The market only ever receives a name-and-email sign-in, never access to Drive files. No third parties and no analytics; the only external scripts are Google's, loaded only when Drive is used.

## License

[MIT](LICENSE) © 2026 Leonardo Bordoni
