const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = __dirname;
const port = Number(process.env.PORT || 3000);
loadEnv();

const production = process.env.NODE_ENV === "production";

// Every page needs a staff sign-in: a company email and a one-time code sent to it.
// All settings come from the environment (Coolify), never from this repo.
const sessionSecret = String(process.env.SESSION_SECRET || "").trim();
const allowedDomains = String(process.env.ALLOWED_DOMAINS || "")
  .split(",")
  .map((domain) => domain.trim().toLowerCase().replace(/^@/, ""))
  .filter(Boolean);
const sessionDays = Math.min(Math.max(Number(process.env.SESSION_DAYS) || 4, 1), 30);
const smtp = {
  host: String(process.env.SMTP_HOST || "").trim(),
  port: Number(process.env.SMTP_PORT || 465),
  user: String(process.env.SMTP_USER || "").trim(),
  pass: String(process.env.SMTP_PASS || "").replace(/\s+/g, ""),
  from: String(process.env.MAIL_FROM || process.env.SMTP_USER || "").trim()
};
const smtpReady = Boolean(smtp.host && smtp.user && smtp.pass);
// Only on a developer's machine, with no SMTP set up: the code is printed in the terminal instead of emailed.
const printCodes = !production && !smtpReady;
const signInReady = Boolean(sessionSecret && allowedDomains.length && (smtpReady || printCodes));

const codeMinutes = 10;
const codeTries = 5;
const codes = new Map(); // email -> { hash, expires, tries }
const sendLimits = new Map(); // "email:x" or "ip:x" -> { count, first }
const sendWindow = 15 * 60 * 1000;
const maxSendsPerEmail = 3;
const maxSendsPerAddress = 10;

// HR Pages need the HR passcode as well, on top of the staff sign-in.
const hrPass = normalizePasscode(process.env.HR_PASS || "");
const hrHome = "/hr";
const hrSessionHours = 12;
const hrFailures = new Map();
const maxHrFailures = 20;

// Short addresses for the card pages.
const routes = {
  "/hr": "/pages/hr.html",
  "/beforest": "/pages/beforest.html",
  "/newsletters": "/pages/collective-newsletters.html",
  "/bulletins": "/pages/bulletins.html"
};

const hrOnlyFiles = [
  "/pages/hr.html",
  "/pages/beforest-employee-onboarding.html",
  "/pages/beforest-employee-offboarding.html"
];

const types = {
  ".html": "text/html; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".css": "text/css; charset=utf-8",
  ".pdf": "application/pdf"
};

// Everything else in the repo (code, README, .env) is never served.
const servedFolders = ["/pages/", "/bewild/", "/newsletters/", "/bulletins/"];

let mailer = null;
if (smtpReady) {
  mailer = require("nodemailer").createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    requireTLS: smtp.port !== 465,
    auth: { user: smtp.user, pass: smtp.pass },
    // Give up quickly instead of leaving the sign-in page loading for minutes.
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    dnsTimeout: 10000
  });
}

function loadEnv() {
  const envPath = path.join(root, ".env");
  if (!fs.existsSync(envPath)) {
    return;
  }
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
      continue;
    }
    const index = trimmed.indexOf("=");
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, "");
    if (key && !process.env[key]) {
      process.env[key] = value;
    }
  }
}

function normalizePasscode(value) {
  return String(value).trim().replace(/^["']|["']$/g, "");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function cleanUrlPath(url) {
  let decoded;
  try {
    decoded = decodeURIComponent(String(url).split("?")[0]);
  } catch {
    return null;
  }
  if (!decoded.startsWith("/") || /[\0\\]/.test(decoded)) {
    return null;
  }
  const clean = path.posix.normalize(decoded).replace(/^\/+/, "/");
  return clean === "/" ? "/index.html" : clean;
}

function isServed(cleanPath) {
  if (cleanPath === "/index.html") {
    return true;
  }
  return (
    servedFolders.some((folder) => cleanPath.startsWith(folder)) &&
    !cleanPath.includes("/.") &&
    path.extname(cleanPath).toLowerCase() in types
  );
}

function isHrOnly(cleanPath) {
  return hrOnlyFiles.includes(cleanPath);
}

// Where to go after signing in: only a page on this site, never another site.
function safeNext(value) {
  const next = String(value || "");
  if (!next.startsWith("/") || next.startsWith("//") || /[\0\\\r\n]/.test(next) || next.startsWith("/login")) {
    return "/";
  }
  return next;
}

function query(req) {
  return new URLSearchParams(String(req.url || "").split("?")[1] || "");
}

function parseBody(req) {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 2048) {
        req.destroy();
      }
    });
    req.on("end", () => resolve(new URLSearchParams(body)));
  });
}

function same(a, b) {
  const hash = (value) => crypto.createHash("sha256").update(String(value)).digest();
  return crypto.timingSafeEqual(hash(a), hash(b));
}

function hmac(key, value) {
  return crypto.createHmac("sha256", key).update(value).digest("hex");
}

function clientAddress(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",").pop().trim();
  return forwarded || req.socket.remoteAddress;
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0) {
      out[part.slice(0, index).trim()] = part.slice(index + 1).trim();
    }
  }
  return out;
}

function cookie(req, name, value, maxAge) {
  const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

// --- Staff sign-in --------------------------------------------------------------

// A plain company address: ASCII only, one @, and a domain on the allowed list.
function allowedEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  if (email.length > 254 || !/^[a-z0-9._%+-]+@[a-z0-9.-]+$/.test(email)) {
    return null;
  }
  const domain = email.split("@")[1];
  return allowedDomains.includes(domain) ? email : null;
}

function memberCookieValue(email) {
  const expires = Date.now() + sessionDays * 24 * 60 * 60 * 1000;
  const id = Buffer.from(email).toString("base64url");
  return `${id}.${expires}.${hmac(sessionSecret, `member:${id}:${expires}`)}`;
}

function signedInEmail(req) {
  if (!sessionSecret) {
    return null;
  }
  const match = String(cookies(req).member || "").match(/^([A-Za-z0-9_-]+)\.(\d+)\.([0-9a-f]{64})$/);
  if (!match || Number(match[2]) < Date.now() || !same(match[3], hmac(sessionSecret, `member:${match[1]}:${match[2]}`))) {
    return null;
  }
  return allowedEmail(Buffer.from(match[1], "base64url").toString());
}

function overLimit(key, max) {
  const now = Date.now();
  for (const [k, entry] of sendLimits) {
    if (now - entry.first > sendWindow) {
      sendLimits.delete(k);
    }
  }
  const entry = sendLimits.get(key) || { count: 0, first: now };
  if (entry.count >= max) {
    return true;
  }
  entry.count += 1;
  sendLimits.set(key, entry);
  return false;
}

function codeHash(email, code) {
  return hmac(sessionSecret, `code:${email}:${code}`);
}

async function sendCode(email) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  codes.set(email, { hash: codeHash(email, code), expires: Date.now() + codeMinutes * 60 * 1000, tries: 0 });

  if (printCodes) {
    console.log(`[dev only] Sign-in code for ${email}: ${code}`);
    return;
  }
  await mailer.sendMail({
    from: { name: "Beforest Pages", address: smtp.from },
    to: email,
    subject: `${code} is your Beforest Pages code`,
    text:
      `Your code to sign in to Beforest Pages is ${code}.\n\n` +
      `It works for ${codeMinutes} minutes. If you did not ask for it, you can ignore this email.\n\n` +
      `beforest\nNature at Work`
  });
}

function checkCode(email, code) {
  const entry = codes.get(email);
  if (!entry || entry.expires < Date.now()) {
    codes.delete(email);
    return "expired";
  }
  entry.tries += 1;
  if (!/^\d{6}$/.test(code) || !same(entry.hash, codeHash(email, code))) {
    if (entry.tries >= codeTries) {
      codes.delete(email);
      return "expired";
    }
    return "wrong";
  }
  codes.delete(email);
  return "ok";
}

// --- Pages for signing in ------------------------------------------------------

function page(res, status, title, body) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow"
  });
  res.end(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>${escapeHtml(title)}</title>
    <style>
      @font-face{font-family:"ABC Arizona Flare";src:url("https://files.ops.beforest.co/fonts_beforest_arizona/ABCArizonaFlare-Light.e9c1597c.woff2") format("woff2");font-weight:300;font-display:swap}
      @font-face{font-family:"ABC Arizona Flare";src:url("https://files.ops.beforest.co/fonts_beforest_arizona/ABCArizonaFlare-Regular.cbcc518c.woff2") format("woff2");font-weight:400;font-display:swap}
      @font-face{font-family:"ABC Arizona Flare";src:url("https://files.ops.beforest.co/fonts_beforest_arizona/ABCArizonaFlare-Medium.7ce0f1db.woff2") format("woff2");font-weight:500;font-display:swap}
      *{box-sizing:border-box}
      body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fdfbf7;color:#342e29;font-family:"ABC Arizona Flare",Georgia,serif}
      form{width:min(390px,calc(100% - 32px));display:grid;gap:16px}
      .mark{font-size:1.1rem;font-weight:500;letter-spacing:.02em}
      h1{margin:0;font-size:clamp(2.2rem,7vw,3.4rem);font-weight:500;line-height:1}
      p{margin:0;font-size:1.08rem;line-height:1.45}
      label{font-weight:500}
      input,button{width:100%;height:48px;border-radius:0;font:inherit}
      input{border:1px solid #51514d;background:#fff;padding:0 12px;color:#000}
      input.code{font-size:1.4rem;letter-spacing:.3em}
      button{border:0;background:#342e29;color:#ffcf83;font-weight:500;letter-spacing:.08em;text-transform:uppercase;cursor:pointer}
      a{color:inherit}
      :focus-visible{outline:2px solid #342e29;outline-offset:3px}
      .error{color:#86312b;font-weight:500}
      .small{color:#51514d;font-size:.95rem}
    </style>
  </head>
  <body>
    ${body}
  </body>
</html>`);
}

function emailPage(res, status, next, message = "", email = "") {
  const note = signInReady ? message : "Sign-in is not set up yet. Please contact the BI team.";
  page(res, status, "Sign in | Beforest Pages", `<form method="post" action="/login/code">
      <span class="mark">beforest</span>
      <h1>Sign In</h1>
      <p>Enter your work email. We will send you a 6-digit code.</p>
      ${note ? `<p class="error" role="alert">${escapeHtml(note)}</p>` : ""}
      <label for="email">Work email</label>
      <input type="email" id="email" name="email" value="${escapeHtml(email)}" autocomplete="email" inputmode="email" required autofocus />
      <input type="hidden" name="next" value="${escapeHtml(next)}" />
      <button type="submit">Send code</button>
      <p class="small">You stay signed in on this device for ${sessionDays} days.</p>
    </form>
    <script>
      // Keeps a link to one newsletter or bulletin (the part after #) working after sign-in.
      var next = document.querySelector('[name="next"]');
      if (location.hash && next.value.indexOf("#") === -1) next.value += location.hash;
      // Shows that something is happening while the email is sent, and stops a second click.
      document.querySelector("form").addEventListener("submit", function () {
        var button = this.querySelector("button");
        button.disabled = true;
        button.textContent = "Sending code…";
      });
    </script>`);
}

function codePage(res, status, email, next, message = "") {
  page(res, status, "Enter code | Beforest Pages", `<form method="post" action="/login/verify">
      <span class="mark">beforest</span>
      <h1>Check Your Email</h1>
      <p>We sent a 6-digit code to <strong>${escapeHtml(email)}</strong>. It works for ${codeMinutes} minutes.</p>
      ${message ? `<p class="error" role="alert">${escapeHtml(message)}</p>` : ""}
      <label for="code">Code</label>
      <input class="code" type="text" id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required autofocus />
      <input type="hidden" name="email" value="${escapeHtml(email)}" />
      <input type="hidden" name="next" value="${escapeHtml(next)}" />
      <button type="submit">Sign in</button>
      <p class="small">No email? Check spam, or <a href="/login?next=${encodeURIComponent(next)}">use a different email</a>.</p>
    </form>`);
}

async function handleSendCode(req, res) {
  const body = await parseBody(req);
  const next = safeNext(body.get("next"));
  const typed = String(body.get("email") || "").trim().slice(0, 254);

  if (!signInReady) {
    emailPage(res, 503, next);
    return;
  }
  const email = allowedEmail(typed);
  if (!email) {
    emailPage(res, 400, next, "Use your Beforest or Bewild work email.", typed);
    return;
  }
  if (overLimit(`ip:${clientAddress(req)}`, maxSendsPerAddress) || overLimit(`email:${email}`, maxSendsPerEmail)) {
    emailPage(res, 429, next, "Too many codes asked for. Please wait 15 minutes and try again.", typed);
    return;
  }
  try {
    await sendCode(email);
  } catch (error) {
    console.error(`Could not send the sign-in email via ${smtp.host}:${smtp.port}:`, error.code || "", error.message);
    emailPage(res, 502, next, "The code could not be sent. Please try again, or contact the BI team.", typed);
    return;
  }
  codePage(res, 200, email, next);
}

async function handleVerify(req, res) {
  const body = await parseBody(req);
  const next = safeNext(body.get("next"));
  const email = allowedEmail(body.get("email"));
  const code = String(body.get("code") || "").replace(/\s+/g, "");

  if (!signInReady || !email) {
    emailPage(res, 400, next, signInReady ? "Please start again." : "");
    return;
  }
  const result = checkCode(email, code);
  if (result === "wrong") {
    codePage(res, 401, email, next, "That code is not right. Please check it and try again.");
    return;
  }
  if (result === "expired") {
    emailPage(res, 401, next, "That code has expired or was tried too many times. Ask for a new one.", email);
    return;
  }
  res.writeHead(303, {
    Location: next,
    "Set-Cookie": cookie(req, "member", memberCookieValue(email), sessionDays * 24 * 60 * 60),
    "Cache-Control": "no-store"
  });
  res.end();
}

// --- HR passcode (second step for HR Pages) --------------------------------------

function hrSign(expires) {
  return hmac(hrPass, `hr-session:${expires}`);
}

function hasHrSession(req) {
  if (!hrPass) {
    return false;
  }
  const match = String(cookies(req).hr_session || "").match(/^(\d+)\.([0-9a-f]{64})$/);
  return Boolean(match) && Number(match[1]) > Date.now() && same(match[2], hrSign(match[1]));
}

function hrPage(res, status = 401, message = "") {
  const note = hrPass ? message : "The HR passcode is not set up yet. Please contact the BI team.";
  page(res, status, "HR Pages", `<form method="post" action="/hr-login">
      <span class="mark">beforest</span>
      <h1>HR Pages</h1>
      <p>These pages are for the HR team. Enter the HR passcode to continue.</p>
      ${note ? `<p class="error" role="alert">${escapeHtml(note)}</p>` : ""}
      <label for="pass">HR passcode</label>
      <input type="password" id="pass" name="pass" autocomplete="current-password" required autofocus />
      <button type="submit">Open HR pages</button>
      <a href="/">Back to home</a>
    </form>
    <script>
      // Comes back to this same page after the passcode.
      document.querySelector("form").action = "/hr-login?next=" + encodeURIComponent(location.pathname) + location.hash;
    </script>`);
}

async function handleHrLogin(req, res) {
  const address = clientAddress(req);
  const body = await parseBody(req);
  const now = Date.now();
  for (const [key, entry] of hrFailures) {
    if (now - entry.first > sendWindow) {
      hrFailures.delete(key);
    }
  }
  if ((hrFailures.get(address)?.count || 0) >= maxHrFailures) {
    hrPage(res, 429, "Too many wrong attempts. Please try again in 15 minutes.");
    return;
  }
  if (hrPass && same(normalizePasscode(body.get("pass") || ""), hrPass)) {
    hrFailures.delete(address);
    const expires = Date.now() + hrSessionHours * 60 * 60 * 1000;
    const next = cleanUrlPath(query(req).get("next") || "");
    res.writeHead(303, {
      Location: next && (next === hrHome || isHrOnly(next)) ? next : hrHome,
      "Set-Cookie": cookie(req, "hr_session", `${expires}.${hrSign(expires)}`, hrSessionHours * 60 * 60)
    });
    res.end();
    return;
  }
  const entry = hrFailures.get(address) || { count: 0, first: now };
  entry.count += 1;
  hrFailures.set(address, entry);
  hrPage(res, 401, "Incorrect passcode.");
}

// --- Server ------------------------------------------------------------------------

const server = http.createServer((req, res) => {
  let cleanPath = cleanUrlPath(req.url || "/");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");

  if (cleanPath === "/healthz") {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("ok");
    return;
  }

  if (cleanPath === "/robots.txt") {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("User-agent: *\nDisallow: /\n");
    return;
  }

  if (cleanPath === "/login") {
    if (signedInEmail(req)) {
      res.writeHead(303, { Location: safeNext(query(req).get("next")) });
      res.end();
      return;
    }
    emailPage(res, 200, safeNext(query(req).get("next")));
    return;
  }

  if (cleanPath === "/login/code" && req.method === "POST") {
    handleSendCode(req, res);
    return;
  }

  if (cleanPath === "/login/verify" && req.method === "POST") {
    handleVerify(req, res);
    return;
  }

  if (cleanPath === "/logout") {
    res.writeHead(303, {
      Location: "/login",
      "Set-Cookie": [cookie(req, "member", "", 0), cookie(req, "hr_session", "", 0)]
    });
    res.end();
    return;
  }

  // Everything below needs a staff sign-in.
  const email = signedInEmail(req);
  if (!email) {
    const wanted = String(req.url || "/");
    if (req.method === "GET" && (!cleanPath || cleanPath === "/index.html" || routes[cleanPath] || path.extname(cleanPath) === ".html")) {
      res.writeHead(303, { Location: `/login?next=${encodeURIComponent(safeNext(wanted))}`, "Cache-Control": "no-store" });
    } else {
      res.writeHead(401, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
      res.write("Please sign in.");
    }
    res.end();
    return;
  }

  if (cleanPath === "/hr-login") {
    if (req.method === "POST") {
      handleHrLogin(req, res);
      return;
    }
    res.writeHead(303, { Location: hrHome });
    res.end();
    return;
  }

  // The file address and a trailing slash both go to the short address.
  for (const [route, file] of Object.entries(routes)) {
    if (cleanPath === file || cleanPath === `${route}/`) {
      res.writeHead(302, { Location: route });
      res.end();
      return;
    }
  }

  if (routes[cleanPath]) {
    cleanPath = routes[cleanPath];
  }

  if (!cleanPath || !isServed(cleanPath)) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const hrOnly = isHrOnly(cleanPath);
  if (hrOnly && !hasHrSession(req)) {
    hrPage(res);
    return;
  }

  fs.readFile(path.join(root, cleanPath), (error, data) => {
    if (error) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    // Signed-in pages are private to the person: browsers may keep them only briefly, and never for others.
    const headers = {
      "Content-Type": types[path.extname(cleanPath).toLowerCase()],
      "Cache-Control": hrOnly ? "private, no-store" : "private, no-cache"
    };
    res.writeHead(200, headers);
    res.end(data);
  });
});

server.listen(port, () => {
  console.log(`Beforest pages running at http://localhost:${port}`);
  if (!sessionSecret) console.warn("SESSION_SECRET is not set. Nobody can sign in.");
  if (!allowedDomains.length) console.warn("ALLOWED_DOMAINS is not set. Nobody can sign in.");
  if (!smtpReady) {
    console.warn(
      printCodes
        ? "SMTP is not set. Sign-in codes are printed here (development only)."
        : "SMTP is not set. Nobody can sign in."
    );
  } else {
    console.log(`Sign-in codes are sent from ${smtp.from}. Allowed: ${allowedDomains.join(", ")}. Sessions last ${sessionDays} days.`);
    mailer.verify().then(
      () => console.log("SMTP connection works."),
      (error) => console.error(`SMTP connection to ${smtp.host}:${smtp.port} failed:`, error.code || "", error.message)
    );
  }
  if (!hrPass) console.warn("HR_PASS is not set. HR pages are locked for everyone.");
});
