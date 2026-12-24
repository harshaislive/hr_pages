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

Only the HR pages need a passcode: `/hr`, `pages/beforest-employee-onboarding.html` and `pages/beforest-employee-offboarding.html`. The server checks it before sending any of these files. After logging in, people go back to the page they asked for.

Set it as an environment variable. Never write it in this repo:

```bash
HR_PASS=your-hr-passcode
```

If `HR_PASS` is missing, HR pages stay locked for everyone. Changing it logs everyone out.

To lock another page, add it to `hrOnlyFiles` in `server.js` and link it from `pages/hr.html`.

Do not host this branch on GitHub Pages, because it cannot check the HR passcode.

## Coolify

Use the Git repository deployment flow.

- Build pack: Nixpacks or Dockerfile
- Start command for Nixpacks: `npm start`
- Port: `3000`
- Health check path: `/healthz`
- Environment variable: `HR_PASS=your-hr-passcode`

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
4. Open `/bulletins` locally, pick the year and check the card opens the right file.
5. Commit and push to the branch Coolify deploys.

A month with no file between the first and the latest bulletin shows as "Not added yet".
