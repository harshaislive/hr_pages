const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = __dirname;
const port = Number(process.env.PORT || 3000);
loadEnv();

// The HR passcode is only ever set in the environment. If it is missing, HR pages stay locked.
const hrPass = normalizePasscode(process.env.HR_PASS || "");
const hrHome = "/hr";

// Short addresses for the card pages.
const routes = {
  "/hr": "/pages/hr.html",
  "/beforest": "/pages/beforest.html",
  "/newsletters": "/pages/collective-newsletters.html",
  "/bulletins": "/pages/bulletins.html"
};

// Only these files need the HR passcode. Newsletters and bulletins are open to everyone.
const hrOnlyFiles = [
  "/pages/hr.html",
  "/pages/beforest-employee-onboarding.html",
  "/pages/beforest-employee-offboarding.html"
];
const sessionHours = 12;
const maxFailures = 20;
const failureWindow = 15 * 60 * 1000;
const failures = new Map();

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
const publicFolders = ["/pages/", "/bewild/", "/newsletters/", "/bulletins/"];

function isHrOnly(cleanPath) {
  return hrOnlyFiles.includes(cleanPath);
}

// After login, go back to the HR page that was asked for. Anything else goes to the HR home.
function afterLogin(req) {
  const next = new URLSearchParams((req.url || "").split("?")[1] || "").get("next") || "";
  const clean = cleanUrlPath(next);
  if (clean && (clean === hrHome || isHrOnly(clean))) {
    return clean;
  }
  return hrHome;
}

function cleanUrlPath(url) {
  let decoded;
  try {
    decoded = decodeURIComponent(url.split("?")[0]);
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
    publicFolders.some((folder) => cleanPath.startsWith(folder)) &&
    !cleanPath.includes("/.") &&
    path.extname(cleanPath).toLowerCase() in types
  );
}

function loadEnv() {
  const envPath = path.join(root, ".env");

  if (!fs.existsSync(envPath)) {
    return;
  }

  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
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

function parseBody(req) {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1024) {
        req.destroy();
      }
    });
    req.on("end", () => resolve(new URLSearchParams(body)));
  });
}

function same(a, b) {
  const hash = (value) => crypto.createHash("sha256").update(value).digest();
  return crypto.timingSafeEqual(hash(a), hash(b));
}

function sign(expires) {
  return crypto.createHmac("sha256", hrPass).update(`hr-session:${expires}`).digest("hex");
}

function hasHrSession(req) {
  if (!hrPass) {
    return false;
  }
  return (req.headers.cookie || "").split(";").some((cookie) => {
    const match = cookie.trim().match(/^hr_session=(\d+)\.([0-9a-f]{64})$/);
    return Boolean(match) && Number(match[1]) > Date.now() && same(match[2], sign(match[1]));
  });
}

function sessionCookie(req, value, maxAge) {
  const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  return `hr_session=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

function clientAddress(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",").pop().trim();
  return forwarded || req.socket.remoteAddress;
}

function recentFailures(address) {
  const now = Date.now();
  for (const [key, entry] of failures) {
    if (now - entry.first > failureWindow) {
      failures.delete(key);
    }
  }
  return failures.get(address)?.count || 0;
}

function sendLogin(res, status = 401, message = "") {
  const note = hrPass ? message : "The passcode is not set up yet. Please contact the BI team.";
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>HR Pages</title>
    <style>
      @font-face{font-family:"ABC Arizona Flare";src:url("https://files.ops.beforest.co/fonts_beforest_arizona/ABCArizonaFlare-Light.e9c1597c.woff2") format("woff2");font-weight:300;font-style:normal;font-display:swap}
      @font-face{font-family:"ABC Arizona Flare";src:url("https://files.ops.beforest.co/fonts_beforest_arizona/ABCArizonaFlare-Regular.cbcc518c.woff2") format("woff2");font-weight:400;font-style:normal;font-display:swap}
      @font-face{font-family:"ABC Arizona Flare";src:url("https://files.ops.beforest.co/fonts_beforest_arizona/ABCArizonaFlare-Medium.7ce0f1db.woff2") format("woff2");font-weight:500;font-style:normal;font-display:swap}
      *{box-sizing:border-box}
      body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fdfbf7;color:#342e29;font-family:"ABC Arizona Flare",Georgia,serif}
      form{width:min(390px,calc(100% - 32px));display:grid;gap:16px}
      h1{margin:0;font-size:clamp(2.2rem,7vw,3.4rem);font-weight:500;line-height:1}
      p{margin:0;font-size:1.08rem;line-height:1.45}
      label{font-weight:500}
      input,button{width:100%;height:48px;border-radius:0;font:inherit}
      input{border:1px solid #51514d;background:#fff;padding:0 12px;color:#000}
      button{border:0;background:#342e29;color:#ffcf83;font-weight:500;letter-spacing:.08em;text-transform:uppercase;cursor:pointer}
      a{color:inherit}
      :focus-visible{outline:2px solid #342e29;outline-offset:3px}
      .error{color:#86312b;font-weight:500}
    </style>
  </head>
  <body>
    <form method="post" action="/login">
      <h1>HR Pages</h1>
      <p>These pages are for the HR team. Enter the HR passcode to continue.</p>
      ${note ? `<p class="error" role="alert">${note}</p>` : ""}
      <label for="pass">Passcode</label>
      <input type="password" id="pass" name="pass" autocomplete="current-password" required autofocus />
      <button type="submit">Open HR pages</button>
      <a href="/">Back to home</a>
    </form>
    <script>
      // Comes back to this same page after login.
      document.querySelector("form").action = "/login?next=" + encodeURIComponent(location.pathname) + location.hash;
    </script>
  </body>
</html>`);
}

async function handleLogin(req, res) {
  const address = clientAddress(req);
  const body = await parseBody(req);

  if (recentFailures(address) >= maxFailures) {
    sendLogin(res, 429, "Too many wrong attempts. Please try again in 15 minutes.");
    return;
  }

  if (hrPass && same(normalizePasscode(body.get("pass") || ""), hrPass)) {
    failures.delete(address);
    const expires = Date.now() + sessionHours * 60 * 60 * 1000;
    res.writeHead(302, {
      Location: afterLogin(req),
      "Set-Cookie": sessionCookie(req, `${expires}.${sign(expires)}`, sessionHours * 60 * 60)
    });
    res.end();
    return;
  }

  const entry = failures.get(address) || { count: 0, first: Date.now() };
  entry.count += 1;
  failures.set(address, entry);
  sendLogin(res, 401, "Incorrect passcode.");
}

const server = http.createServer((req, res) => {
  let cleanPath = cleanUrlPath(req.url || "/");

  if (cleanPath === "/healthz") {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("ok");
    return;
  }

  if (cleanPath === "/login") {
    if (req.method === "POST") {
      handleLogin(req, res);
      return;
    }
    res.writeHead(302, { Location: hrHome });
    res.end();
    return;
  }

  if (cleanPath === "/logout") {
    res.writeHead(302, { Location: "/", "Set-Cookie": sessionCookie(req, "", 0) });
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
    sendLogin(res);
    return;
  }

  fs.readFile(path.join(root, cleanPath), (error, data) => {
    if (error) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const headers = { "Content-Type": types[path.extname(cleanPath).toLowerCase()] };
    if (hrOnly) {
      headers["Cache-Control"] = "private, no-store";
    } else if (path.extname(cleanPath).toLowerCase() === ".html") {
      // Pages are small and change monthly (new bulletins, newsletters), so browsers always fetch the latest.
      headers["Cache-Control"] = "no-cache";
    }
    res.writeHead(200, headers);
    res.end(data);
  });
});

server.listen(port, () => {
  console.log(`HR pages running at http://localhost:${port}`);
  if (!hrPass) {
    console.warn("HR_PASS is not set. HR pages are locked for everyone.");
  }
});
