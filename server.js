const express = require("express"),
  fs = require("node:fs"),
  path = require("node:path"),
  c = require("node:crypto"),
  { DatabaseSync } = require("node:sqlite"),
  multer = require("multer"),
  zip = require("yauzl"),
  { rateLimit } = require("express-rate-limit");
const env = process.env,
  port = Number(env.PORT || 3211),
  origin = env.ORIGIN || env.RENDER_EXTERNAL_URL || "http://localhost:" + port,
  secure = origin.startsWith("https://");
if (
  new URL(origin).origin !== origin ||
  (!secure && origin !== "http://localhost:" + port)
)
  throw Error("Set ORIGIN to https://yourdomain without a trailing slash");
const dir = path.resolve(
  env.DATA_DIR ||
    path.join(env.LOCALAPPDATA || require("os").homedir(), "AshbrookStore"),
);
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const token = () => c.randomBytes(32).toString("hex"),
  digest = (s) => c.createHash("sha256").update(s).digest();
const keyfile = path.join(dir, "admin-key.txt");
if (!fs.existsSync(keyfile))
  fs.writeFileSync(keyfile, token(), { mode: 0o600, flag: "wx" });
const key = fs.readFileSync(keyfile, "utf8").trim();
if (key.length < 32) throw Error("Invalid admin key");
const db = new DatabaseSync(path.join(dir, "store.db")),
  sql = (s) => db.prepare(s);
db.exec(
  "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS games(id INTEGER PRIMARY KEY,info TEXT,latest INTEGER); CREATE TABLE IF NOT EXISTS builds(id INTEGER PRIMARY KEY AUTOINCREMENT,game INTEGER REFERENCES games,version TEXT,notes TEXT,date INTEGER,size INTEGER,file TEXT,hidden INTEGER DEFAULT 0, UNIQUE(game,version)); CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,salt TEXT,hash BLOB); CREATE TABLE IF NOT EXISTS purchases(name TEXT REFERENCES users,game INTEGER REFERENCES games,session TEXT UNIQUE,PRIMARY KEY(name,game));",
);
if (
  !sql("PRAGMA table_info(builds)")
    .all()
    .some((column) => column.name === "installer")
)
  db.exec("ALTER TABLE builds ADD COLUMN installer INTEGER NOT NULL DEFAULT 0");
const stillOpenDescription =
  "Your shift isn't over yet.\n\nStill Open is a first-person supermarket horror game where an ordinary shift takes an unsettling turn. Serve customers, work the checkout, and follow your tasks as strange events interrupt the routine.\n\nPay attention to your surroundings, explore beyond the shop floor, and piece together what is happening around the store. Familiar places start to feel different when you have a reason to look more closely.\n\nThis is an unfinished alpha. The story, gameplay, and environments are still being developed, and this build contains frequent bugs, crashes, and incomplete features.";
if (!sql("SELECT id FROM games").get())
  sql("INSERT INTO games(info) VALUES(?)").run(
    JSON.stringify({
      title: "Still Open",
      genre: "Horror",
      stage: "Unfinished Alpha",
      description: stillOpenDescription,
      requirements:
        "Windows 64-bit. Hardware requirements are still being tested.",
      price: 99,
      cover: "",
      shots: [],
      trailer: "",
    }),
  );
sql(
  "UPDATE games SET info=json_set(info,'$.description',?) WHERE id=1 AND json_extract(info,'$.description')=?",
).run(stillOpenDescription, "Still Open is a supermarket horror game in early alpha.");
db.exec(
  "UPDATE games SET info=json_set(info,'$.stage','Unfinished Alpha') WHERE id=1 AND json_extract(info,'$.stage')='Early Alpha'",
);
db.exec(
  "CREATE TABLE IF NOT EXISTS web_sessions(token_hash TEXT PRIMARY KEY,name TEXT NOT NULL,expires INTEGER NOT NULL)",
);
const sessionHash = (value) => (value ? digest(value).toString("hex") : "");
const app = express(),
  stripe =
    env.STRIPE_SECRET_KEY?.trim().startsWith("sk_test_") &&
    env.STRIPE_WEBHOOK_SECRET
      ? require("stripe")(env.STRIPE_SECRET_KEY.trim())
      : null;
if (secure) app.set("trust proxy", env.RENDER === "true" ? 1 : "loopback");
app.get("/healthz", (req, res) => res.status(200).send("ok"));
app.use(
  require("helmet")({
    contentSecurityPolicy: {
      directives: {
        "img-src": ["'self'", "https:"],
        "media-src": ["'self'", "https:"],
        "upgrade-insecure-requests": secure ? [] : null,
      },
    },
    strictTransportSecurity: secure,
  }),
);
app.post("/webhook", express.raw({ type: "application/json" }), (q, r) => {
  if (!stripe) return r.sendStatus(503);
  let e;
  try {
    e = stripe.webhooks.constructEvent(
      q.body,
      q.headers["stripe-signature"],
      env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    return r.sendStatus(400);
  }
  const s = e.data.object,
    m = s.metadata;
  if (
    !e.livemode &&
    [
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
    ].includes(e.type) &&
    s.payment_status === "paid" &&
    s.currency === "usd" &&
    m?.store === origin &&
    s.amount_total === Number(m.price) &&
    s.amount_total > 0
  )
    sql("INSERT OR IGNORE INTO purchases VALUES(?,?,?)").run(
      m.name,
      Number(m.game),
      s.id,
    );
  r.sendStatus(200);
});
function check(ok, msg = "Invalid request", status = 400) {
  if (!ok) throw Object.assign(Error(msg), { status });
}
app.use((q, r, next) => {
  if (
    secure &&
    q.method === "GET" &&
    q.headers.host !== new URL(origin).host &&
    [env.RENDER_EXTERNAL_HOSTNAME, "www." + new URL(origin).host].includes(
      q.headers.host,
    )
  )
    return r.redirect(302, origin + q.originalUrl);
  check(q.headers.host === new URL(origin).host, "Wrong host", 403);
  if (
    q.method === "POST" &&
    !(q.path.startsWith("/device/") && !q.headers.origin && !q.headers.cookie)
  )
    check(q.headers.origin === origin, "Wrong origin", 403);
  r.set("Cache-Control", "private, no-store");
  q.sid = q.headers.cookie?.match(/(?:^|; )sid=([a-f0-9]{64})/)?.[1];
  let s = sql("SELECT name,expires FROM web_sessions WHERE token_hash=?").get(
    sessionHash(q.sid),
  );
  if (s?.expires > Date.now()) q.user = s.name;
  else if (s)
    sql("DELETE FROM web_sessions WHERE token_hash=?").run(sessionHash(q.sid));
  next();
});
app.use(express.json({ limit: "64kb" }));
const { OAuth2Client } = require("google-auth-library");
const googleFile = path.join(dir, "google-client.json");
if (!env.GOOGLE_CLIENT_ID && fs.existsSync(googleFile)) {
  try {
    const { web } = JSON.parse(fs.readFileSync(googleFile, "utf8"));
    if (
      !web.client_id?.endsWith(".apps.googleusercontent.com") ||
      !web.client_secret ||
      !web.redirect_uris?.includes(origin + "/auth/google/callback")
    )
      throw Error();
    env.GOOGLE_CLIENT_ID = web.client_id;
    env.GOOGLE_CLIENT_SECRET = web.client_secret;
  } catch {
    console.warn(
      "Google login disabled. Check the web client file and callback URL.",
    );
  }
}
const google =
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? new OAuth2Client(
        env.GOOGLE_CLIENT_ID,
        env.GOOGLE_CLIENT_SECRET,
        origin + "/auth/google/callback",
      )
    : null;
const cookieOptions = { httpOnly: true, sameSite: "lax", secure };
function signIn(q, r, name) {
  sql("DELETE FROM web_sessions WHERE token_hash=?").run(sessionHash(q.sid));
  let sid = token(),
    maxAge = name === "@admin" ? 3600000 : 30 * 86400000;
  sql("INSERT INTO web_sessions VALUES(?,?,?)").run(
    sessionHash(sid),
    name,
    Date.now() + maxAge,
  );
  sql("DELETE FROM web_sessions WHERE expires<=?").run(Date.now());
  r.cookie("sid", sid, { ...cookieOptions, path: "/", maxAge });
}
app.get("/auth/google", (q, r) => {
  check(google, "Google login needs configuration", 503);
  const verifier = token();
  r.cookie("google_flow", verifier, {
    ...cookieOptions,
    maxAge: 600000,
    path: "/auth/google",
  });
  r.redirect(
    google.generateAuthUrl({
      scope: ["openid", "email"],
      prompt: "select_account",
      state: digest("state" + verifier).toString("hex"),
      code_challenge_method: "S256",
      code_challenge: digest(verifier).toString("base64url"),
    }),
  );
});
app.get("/auth/google/callback", async (q, r) => {
  let verifier = q.headers.cookie?.match(
    /(?:^|; )google_flow=([a-f0-9]{64})/,
  )?.[1];
  r.clearCookie("google_flow", { ...cookieOptions, path: "/auth/google" });
  if (
    !google ||
    !verifier ||
    typeof q.query.code !== "string" ||
    q.query.state !== digest("state" + verifier).toString("hex")
  )
    return r.redirect("/#library/error");
  try {
    let { tokens } = await google.getToken({
      code: q.query.code,
      codeVerifier: verifier,
    });
    const ticket = await google.verifyIdToken({
      idToken: tokens.id_token,
      audience: env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    if (!payload?.sub || payload.email_verified !== true || !payload.email)
      throw Error();
    const name = "google:" + payload.sub;
    sql("INSERT OR IGNORE INTO users VALUES(?,?,?)").run(
      name,
      token(),
      c.randomBytes(64),
    );
    sql(
      "INSERT INTO google_identity(name,email) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET email=excluded.email",
    ).run(name, payload.email.toLowerCase());
    accounts.ensure(name);
    signIn(q, r, name);
    r.redirect("/#library");
  } catch {
    r.redirect("/#library/error");
  }
});

const derive = require("util").promisify(c.scrypt);
app.post(
  "/auth",
  rateLimit({
    limit: 20,
    windowMs: 600000,
    message: "Too many attempts. Try again later.",
  }),
  async (q, r) => {
    let { action, name, password } = q.body;
    if (action === "logout") {
      sql("DELETE FROM web_sessions WHERE token_hash=?").run(
        sessionHash(q.sid),
      );
      return r.clearCookie("sid", { ...cookieOptions, path: "/" }).end();
    }
    check(
      typeof password === "string" &&
        password.length >= 12 &&
        password.length <= 256,
      "Use 12–256 characters.",
    );
    if (action === "admin") {
      check(
        c.timingSafeEqual(digest(password.trim()), digest(key)),
        "Incorrect key",
        401,
      );
      name = "@admin";
    } else {
      check(
        typeof name === "string" &&
          ((action === "login" && /^[\w-]{3,32}$/.test(name)) ||
            (name.length <= 254 &&
              /^[a-zA-Z0-9._%+!#$&*=?^{}|~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(
                name,
              ))),
        "Enter a valid email address.",
      );
      name = name.toLowerCase();
      let u = action === "login" ? accounts.findUser(name) : undefined,
        salt = u?.salt || token(),
        hash = await derive(password, salt, 64);
      if (action === "register") {
        check(accounts.available(name), "Email already registered", 409);
        check(
          sql("INSERT OR IGNORE INTO users VALUES(?,?,?)").run(name, salt, hash)
            .changes,
          "Email already registered",
        );
        accounts.ensure(name);
      } else {
        check(u && c.timingSafeEqual(hash, u.hash), "Incorrect login", 401);
        name = u.name;
      }
    }
    signIn(q, r, name);
    r.end();
  },
);
const owned = (q, id) =>
  !!q.user &&
  !!sql("SELECT 1 FROM purchases WHERE name=? AND game=?").get(q.user, id);
const tester = require("./cloud")(app, { sql, db, token, check, owned, game });
const accounts = require("./accounts")(app, {
  db,
  sql,
  check,
  signIn,
  revoke: tester.revoke,
});
function game(id) {
  let row = sql("SELECT * FROM games WHERE id=?").get(id);
  check(row, "Game unavailable", 404);
  return { ...JSON.parse(row.info), id: row.id, latest: row.latest };
}
app.get("/api/v1/store", (q, r) =>
  r.json({
    user: q.user?.startsWith("google:") ? "Google player" : q.user,
    account: accounts.get(q.user),
    google: !!google,
    checkout: !!stripe,
    games: sql("SELECT id FROM games")
      .all()
      .map(({ id }) => ({
        ...game(id),
        owned: owned(q, id) || (id === 1 && tester(q.user)),
        builds: sql(
          "SELECT id,version,date,size,notes,hidden,installer FROM builds WHERE game=? AND (hidden=0 OR ?) ORDER BY id DESC",
        ).all(id, Number(q.user === "@admin")),
      })),
  }),
);
app.get("/download/:id", (q, r) => {
  let b = sql("SELECT * FROM builds WHERE id=? AND hidden=0").get(q.params.id);
  check(b, "Unavailable", 404);
  check(
    !game(b.game).price || owned(q, b.game) || (b.game === 1 && tester(q.user)),
    "Purchase required",
    403,
  );
  r.download(
    path.join(dir, b.file),
    "game-" +
      b.game +
      "-" +
      b.version +
      (b.installer ? "-Setup.exe" : "-win.zip"),
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
app.post("/buy/:id", async (q, r) => {
  let g = game(q.params.id);
  let publicDownload = g.downloadUrl;
  try {
    publicDownload ||= JSON.parse(
      fs.readFileSync(path.join(__dirname, "public", "downloads.json"), "utf8"),
    )[String(g.id)]?.url;
  } catch {
    // Managed releases remain available without the optional download file.
  }
  const externalRelease =
    typeof publicDownload === "string" &&
    URL.canParse(publicDownload) &&
    new URL(publicDownload).protocol === "https:";
  check(
    stripe &&
      q.user &&
      q.user !== "@admin" &&
      g.price &&
      (g.latest || externalRelease) &&
      !owned(q, g.id),
    "Checkout unavailable",
  );
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    allowed_payment_method_types: ["card"],
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: g.price,
          product_data: { name: g.title },
        },
      },
    ],
    metadata: {
      name: q.user,
      game: String(g.id),
      price: String(g.price),
      store: origin,
    },
    success_url: origin + "/#library/paid",
    cancel_url: origin + "/#game/" + g.id,
  });
  r.send(session.url);
});
app.use("/manage", (q, r, next) => {
  check(q.user === "@admin", "Admin login required", 403);
  next();
});
const line = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
function media(s) {
  if (!s) return s || "";
  check(
    typeof s === "string" &&
      s.length <= 2048 &&
      URL.canParse(s) &&
      new URL(s).protocol === "https:",
    "Use HTTPS media links",
  );
  return s;
}
app.post("/manage/game", (q, r) => {
  let b = q.body,
    info = {
      title: line(b.title, 90),
      description: line(b.description, 3000),
      stage: line(b.stage, 40),
      genre: line(b.genre, 60),
      price: b.price,
      requirements: line(b.requirements, 2000),
      cover: media(b.cover),
      trailer: media(b.trailer),
      downloadUrl: media(b.downloadUrl),
      shots: line(b.shots, 16000)
        .split(/\r?\n/)
        .filter(Boolean)
        .slice(0, 12)
        .map(media),
    };
  check(
    info.title &&
      Number.isInteger(b.price) &&
      (b.price === 0 || (b.price >= 50 && b.price <= 999999)),
    "Enter a title and a valid USD price ($0 or at least $0.50).",
  );
  if (b.id) {
    game(b.id);
    sql("UPDATE games SET info=? WHERE id=?").run(JSON.stringify(info), b.id);
    r.send(String(b.id));
  } else
    r.send(
      String(
        sql("INSERT INTO games(info) VALUES(?)").run(JSON.stringify(info))
          .lastInsertRowid,
      ),
    );
});
function validate(file) {
  return new Promise((resolve, reject) =>
    zip.open(file, { lazyEntries: true }, (err, z) => {
      if (err) return reject(err);
      let exe = [],
        dirs = new Set(),
        player = new Set();
      z.on("error", reject)
        .on("entry", (e) => {
          let f = e.fileName.toLowerCase();
          if (e.isEncrypted() || f.includes(":") || z.entryCount > 100000) {
            z.close();
            return reject(Error());
          }
          if (f.endsWith(".exe")) exe.push(f.slice(0, -4));
          if (f.includes("_data/")) dirs.add(f.split("_data/")[0]);
          if (f.endsWith("unityplayer.dll")) player.add(path.posix.dirname(f));
          z.readEntry();
        })
        .on("end", () =>
          exe.some((f) => dirs.has(f) && player.has(path.posix.dirname(f)))
            ? resolve()
            : reject(Error()),
        );
      z.readEntry();
    }),
  );
}
const upload = multer({
  dest: dir,
  limits: { fileSize: 4 * 1024 ** 3, files: 1, fields: 5, fieldSize: 16000 },
});
app.post("/manage/upload/:game", upload.single("build"), async (q, r) => {
  check(q.file, "Choose a ZIP or setup wizard");
  try {
    let id = game(q.params.game).id,
      { version, notes, latest } = q.body;
    check(
      typeof version === "string" && /^[\w][\w.+-]{0,49}$/.test(version),
      "Invalid version",
    );
    const installer = /\.exe$/i.test(q.file.originalname);
    if (installer) {
      const fd = fs.openSync(q.file.path, "r");
      try {
        const header = Buffer.alloc(Math.min(q.file.size, 4 * 1024 * 1024));
        fs.readSync(fd, header);
        check(
          header.toString("ascii", 0, 2) === "MZ" &&
            header.includes("NullsoftInst"),
          "Select the NSIS Setup.exe, not the game executable.",
        );
      } finally {
        fs.closeSync(fd);
      }
    } else
      await validate(q.file.path).catch(() =>
        check(
          false,
          "Expected a ZIP with matching .exe, _Data folder and UnityPlayer.dll",
        ),
      );
    let result = sql(
      "INSERT OR IGNORE INTO builds(game,version,notes,date,size,file,installer) VALUES(?,?,?,?,?,?,?)",
    ).run(
      id,
      version,
      line(notes, 8000),
      Date.now(),
      q.file.size,
      q.file.filename,
      Number(installer),
    );
    check(result.changes, "Version already exists");
    if (latest || !game(id).latest)
      sql("UPDATE games SET latest=? WHERE id=?").run(
        result.lastInsertRowid,
        id,
      );
    r.end();
  } catch (e) {
    if (!sql("SELECT id FROM builds WHERE file=?").get(q.file.filename))
      fs.rmSync(q.file.path, { force: true });
    throw e;
  }
});
app.post("/manage/build/:id", (q, r) => {
  let b = sql("SELECT * FROM builds WHERE id=?").get(q.params.id),
    a = q.body.action;
  check(b);
  if (a === "latest") {
    check(!b.hidden);
    sql("UPDATE games SET latest=? WHERE id=?").run(b.id, b.game);
  } else if (a === "notes")
    sql("UPDATE builds SET notes=? WHERE id=?").run(
      line(q.body.notes, 8000),
      b.id,
    );
  else {
    check(
      game(b.game).latest !== b.id,
      "Select a different latest build first",
    );
    if (a === "delete") {
      check(b.hidden);
      fs.rmSync(path.join(dir, b.file), { force: true });
      sql("DELETE FROM builds WHERE id=?").run(b.id);
    } else sql("UPDATE builds SET hidden=? WHERE id=?").run(1 - b.hidden, b.id);
  }
  r.end();
});
app.use(express.static(path.join(__dirname, "public"), { dotfiles: "deny" }));
app.use((e, q, r, next) => {
  if (r.headersSent) return next(e);
  if (
    q.path.startsWith("/buy/") &&
    typeof e.type === "string" &&
    e.type.startsWith("Stripe")
  ) {
    console.error("Stripe checkout failed", {
      type: e.type,
      code: e.code,
      param: e.param,
      requestId: e.requestId,
    });
    if (e.type === "StripeAuthenticationError")
      return r
        .status(502)
        .send(
          "Stripe rejected the test secret key. Replace STRIPE_SECRET_KEY in Render with the sandbox secret key.",
        );
    const message = String(e.message || "Stripe could not create checkout.")
      .replace(/(?:sk|rk|pk)_(?:test|live)_[^\s"']+/g, "[hidden key]")
      .replace(/whsec_[^\s"']+/g, "[hidden secret]")
      .slice(0, 500);
    return r.status(502).send("Stripe checkout: " + message);
  }
  r.status(e.status || 400).send(
    e.status && e.status < 500 && e.type === undefined
      ? e.message
      : e.code === "LIMIT_FILE_SIZE"
        ? "4 GiB limit"
        : "Request failed. Check the server configuration.",
  );
});
if (require.main === module) {
  let server = app.listen(
    port,
    secure && env.RENDER === "true" ? "0.0.0.0" : "127.0.0.1",
    () => console.log(origin, "Admin key file:", keyfile),
  );
  server.requestTimeout = 3600000;
  if (env.OPEN_STORE === "1" && origin === "http://localhost:3211")
    server.on("listening", () =>
      require("child_process").execFile("explorer.exe", [origin]),
    );
}
module.exports = app;
