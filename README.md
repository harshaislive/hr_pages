# HR Pages

Static quick pages for HR and internal links.

## Local Preview

```bash
npm start
```

Then open `http://localhost:3000`.

## What Is Where

The home page shows two cards.

- **Beforest Pages** (`/beforest`) is open to everyone, with no passcode. It has Collective Newsletters (`/newsletters`), Monthly Bulletins (`/bulletins`) and the two Codex guides.
- **HR Pages** (`/hr`) needs the HR passcode. It has Employee Onboarding and Employee Offboarding.

## Login

**Every page needs a staff sign-in.** People enter their work email, get a 6-digit code by email, and stay signed in on that device for `SESSION_DAYS` days. Only emails on the `ALLOWED_DOMAINS` list get a code.

- A code works for 10 minutes and for 5 tries. One email can ask for 3 codes per 15 minutes.
- **HR Pages** (`/hr`, onboarding, offboarding) also need the shared HR passcode (`HR_PASS`), as a second step. It is remembered for 12 hours.
- "Sign out" (home page and HR Pages) ends both.
- Search engines are told not to list the site.

Set these as environment variables in Coolify. Never write their values in this repo (`.env.example` lists them):

| Variable | What it is |
|---|---|
| `SESSION_SECRET` | Long random text. Changing it signs everyone out. |
| `ALLOWED_DOMAINS` | Email domains that may sign in, comma-separated, e.g. `beforest.co,bewild.in` |
| `SESSION_DAYS` | How long a sign-in lasts (default 4) |
| `SMTP_HOST`, `SMTP_PORT` | For Gmail: `smtp.gmail.com`, `465` |
| `SMTP_USER`, `SMTP_PASS` | The sending account and its app password (not the normal password) |
| `MAIL_FROM` | Optional. Sender address, if different from `SMTP_USER` |
| `HR_PASS` | The HR passcode |

If any sign-in setting is missing, nobody can sign in and the sign-in page says so. On a developer's machine with no SMTP set, the code is printed in the terminal instead of emailed (never on the live site).

To lock another page for HR only, add it to `hrOnlyFiles` in `server.js` and link it from `pages/hr.html`.

Do not host this repo on GitHub Pages: it cannot check sign-ins, so every page would be open.

## Coolify

Use the Git repository deployment flow.

- Build pack: Nixpacks or Dockerfile
- Start command for Nixpacks: `npm start`
- Port: `3000`
- Health check path: `/healthz`
- Environment variables: see Login

## Add A Page

1. Add the HTML file inside `pages/`.
2. Add a card for it in `pages/beforest.html` (open to everyone) or `pages/hr.html` (HR only). An HR page must also be locked in `server.js` (see Login).
3. Commit and push.

## Add A Month Of Newsletters

1. In Mailchimp, get the HTML of the five newsletters sent to members (not the test copies).
2. Save them in `newsletters/YYYY-MM/` as `hammiyala.html`, `hyderabad.html`, `mumbai.html`, `poomaale-1.html` and `poomaale-2.html`.
3. Save a picture of the top of the newsletter (600 x 600) as `cover.jpg` in the same folder. It is shown on the envelopes.
4. In `pages/collective-newsletters.html`, add the month at the top of the `MONTHS` list.
5. Open each one locally and check that the pictures load.
6. Commit and push to the branch Coolify deploys.

## Add A Bulletin

Bulletins stay in the shared "Bulletin" folder in Google Drive. The page only links to them, so no file goes into this repo.

1. Upload the bulletin to the "Bulletin" folder in Drive. PDF is best: it opens quickly on phones.
2. Open the file in Drive and copy the id from its link: `drive.google.com/file/d/<id>/view`.
3. In `pages/bulletins.html`, add a line to the `BULLETINS` list: `{ month: "YYYY-MM", id: "<id>" },`. Add `note: "..."` if the file covers one team only.
4. Keep the file under 100 MB (compress the pictures before exporting). Bulletins open inside the page through Drive's preview, and Drive will not preview files over about 105 MB. If a file is bigger, add `mb: <size>` to its line: the page then says it is too large and links to Drive instead of showing an error.
5. Open `/bulletins` locally, pick the year, click the month and check the bulletin shows.
6. Commit and push to the branch Coolify deploys.

A month with no file between the first and the latest bulletin shows as "Not added yet".

If a team made the bulletin as a Canva design or an ArcGIS StoryMap and there is no file, use its link instead of a Drive id: `{ month: "YYYY-MM", source: "Canva", embed: "<share link>/view?embed", original: "<share link>/view" },` (for a StoryMap, `embed` is the story link and `original` can be left out). The design must be viewable by anyone with the link. It shows inside the page like the other bulletins. Ask the team for a PDF copy in Drive as well, because the page breaks if they delete or unshare the design.

Bulletins are listed under the month they were presented, as in the file name. The December bulletin covers November's work and is listed as December.
