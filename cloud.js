const { rateLimit } = require("express-rate-limit");
const { createHash } = require("node:crypto");
module.exports = function (app, { sql, db, token, check, owned, game }) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS progress(name TEXT PRIMARY KEY REFERENCES users,revision INTEGER DEFAULT 0,data TEXT DEFAULT '[]');CREATE TABLE IF NOT EXISTS testers(name TEXT PRIMARY KEY REFERENCES users)",
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS activations(hash TEXT PRIMARY KEY,name TEXT NOT NULL REFERENCES users)",
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS google_identity(name TEXT PRIMARY KEY REFERENCES users,email TEXT NOT NULL)",
  );
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  function sessionFor(q) {
    const value = q.get("Authorization")?.replace(/^Bearer /, "");
    if (!value || !/^[a-f0-9]{64}$/.test(value)) return null;
    return (
      sql("SELECT name FROM activations WHERE hash=?").get(hash(value)) ||
      playing.get(value)
    );
  }
  function savedState(name) {
    const row = sql("SELECT revision,data FROM progress WHERE name=?").get(
      name,
    );
    return {
      revision: row.revision,
      entries: JSON.parse(row.data),
      account: hash(name),
    };
  }
  const waiting = new Map(),
    playing = new Map();
  const isTester = (name) => {
    if (!name) return false;
    const verifiedEmail = sql(
      "SELECT email FROM google_identity WHERE name=?",
    ).get(name)?.email;
    const allowed = (process.env.ALPHA_TESTERS || "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean);
    return (
      !!sql("SELECT 1 FROM testers WHERE name=?").get(name) ||
      allowed.includes(name) ||
      (!!verifiedEmail && allowed.includes(verifiedEmail))
    );
  };
  const canPlay = (name) =>
    name &&
    name !== "@admin" &&
    (!game(1).price || owned({ user: name }, 1) || isTester(name));
  const limited = rateLimit({ limit: 30, windowMs: 60000 });
  app.post("/device/start", limited, (q, r) => {
    for (let map of [waiting, playing])
      for (let [key, item] of map) if (item.until < Date.now()) map.delete(key);
    let code = token().slice(0, 10).toUpperCase(),
      secret = token();
    waiting.set(code, { secret, until: Date.now() + 300000 });
    r.json({ code, secret });
  });
  app.post("/connect", limited, (q, r) => {
    check(q.user && q.user !== "@admin", "Sign in as a player", 401);
    check(
      canPlay(q.user),
      "This account needs a purchase or alpha access.",
      403,
    );
    const item = waiting.get(q.body.code);
    check(
      item && !item.name && item.until > Date.now(),
      "Code invalid, used or expired.",
    );
    item.name = q.user;
    r.end();
  });
  app.post("/device/poll", (q, r) => {
    const { code, secret } = q.body,
      item = waiting.get(code);
    check(
      item && item.until > Date.now() && secret === item.secret,
      "Expired",
      403,
    );
    if (!item.name) return r.status(202).end();
    waiting.delete(code);
    check(canPlay(item.name), "Access denied", 403);
    let ticket = token();
    playing.set(ticket, { name: item.name, until: Date.now() + 86400000 });
    sql("INSERT INTO activations VALUES(?,?)").run(hash(ticket), item.name);
    sql("INSERT OR IGNORE INTO progress(name) VALUES(?)").run(item.name);
    r.json({
      ticket,
      ...savedState(item.name),
    });
  });
  app.post("/device/state", (q, r) => {
    const session = sessionFor(q);
    check(session && canPlay(session.name), "Access denied", 403);
    r.json(savedState(session.name));
  });
  app.post("/device/signout", (q, r) => {
    const value = q.get("Authorization")?.replace(/^Bearer /, "");
    if (value && /^[a-f0-9]{64}$/.test(value)) {
      sql("DELETE FROM activations WHERE hash=?").run(hash(value));
      playing.delete(value);
    }
    r.end();
  });
  app.post("/device/save", (q, r) => {
    let session = sessionFor(q);
    check(session && canPlay(session.name), "Sign in again", 403);
    const { entries, revision } = q.body;
    check(
      Number.isSafeInteger(revision) &&
        Array.isArray(entries) &&
        entries.length <= 128 &&
        entries.every(
          (e) =>
            typeof e?.key === "string" &&
            e.key.startsWith("StillOpen.") &&
            e.key.length < 128 &&
            typeof e.value === "string" &&
            e.value.length <= 16000,
        ),
    );
    check(
      sql(
        "UPDATE progress SET data=?,revision=revision+1 WHERE name=? AND revision=?",
      ).run(JSON.stringify(entries), session.name, revision).changes,
      "Save changed on another PC",
      409,
    );
    r.json({ revision: revision + 1 });
  });
  app.post("/manage/tester", (q, r) => {
    check(q.user === "@admin", "Admin only", 403);
    const name = String(q.body.name).trim().toLowerCase();
    check(
      sql("SELECT 1 FROM users WHERE name=?").get(name),
      "Register an email account first.",
    );
    sql(
      q.body.remove
        ? "DELETE FROM testers WHERE name=?"
        : "INSERT OR IGNORE INTO testers(name) VALUES(?)",
    ).run(name);
    r.end();
  });
  isTester.revoke = (name) => {
    for (const [ticket, session] of playing)
      if (session.name === name) playing.delete(ticket);
  };
  return isTester;
};
