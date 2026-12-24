# HR Pages

Static quick pages for HR and internal links.

## Local Preview

```bash
npm start
```

Then open `http://localhost:3000`.

## Login

The home page and employee pages open without a login. Anyone with the link can read them.

HR pages (`/newsletters`, which shows `pages/collective-newsletters.html`, and everything in `newsletters/`) need the HR passcode. The server checks it before sending any of these files.

Set it as an environment variable. Never write it in this repo:

```bash
HR_PASS=your-hr-passcode
```

If `HR_PASS` is missing, HR pages stay locked for everyone. Changing it logs everyone out.

To lock another page, add it to `isHrOnly` in `server.js`.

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
2. Add a link to it in `index.html`, under "For employees" or "For HR". An HR page must also be locked in `server.js` (see Login).
3. Commit and push.

## Add A Month Of Newsletters

1. In Mailchimp, get the HTML of the five newsletters sent to members (not the test copies).
2. Save them in `newsletters/YYYY-MM/` as `hammiyala.html`, `hyderabad.html`, `mumbai.html`, `poomaale-1.html` and `poomaale-2.html`.
3. Save a picture of the top of the newsletter (600 x 600) as `cover.jpg` in the same folder. It is shown on the envelopes.
4. In `pages/collective-newsletters.html`, add the month at the top of the `MONTHS` list.
5. Open each one locally and check that the pictures load.
6. Commit and push to the branch Coolify deploys.
