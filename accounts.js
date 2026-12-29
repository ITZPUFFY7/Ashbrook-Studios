const crypto = require("node:crypto");
const { promisify } = require("node:util");
const { rateLimit } = require("express-rate-limit");
const derive = promisify(crypto.scrypt);

module.exports = function accounts(
  app,
  { db, sql, check, sessions, signIn, revoke },
) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS profiles(name TEXT PRIMARY KEY REFERENCES users,display_name TEXT NOT NULL DEFAULT '',username TEXT UNIQUE,email TEXT UNIQUE)",
  );
  db.exec(
    "INSERT OR IGNORE INTO profiles(name,email) SELECT name,CASE WHEN instr(name,'@')>0 AND name NOT LIKE 'google:%' THEN name ELSE NULL END FROM users",
  );
  const emailPattern =
    /^[a-zA-Z0-9._%+!#$&*=?^{}|~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;
  const normalize = (value) =>
    typeof value === "string" ? value.trim().toLowerCase() : "";
  function ensure(name) {
    sql("INSERT OR IGNORE INTO profiles(name,email) VALUES(?,?)").run(
      name,
      emailPattern.test(name) ? name : null,
    );
  }
  function available(value, owner) {
    return (
      !sql("SELECT 1 FROM users WHERE name=? AND name!=?").get(
        value,
        owner || "",
      ) &&
      !sql(
        "SELECT 1 FROM profiles WHERE (email=? OR username=?) AND name!=?",
      ).get(value, value, owner || "")
    );
  }
  function findUser(login) {
    return sql(
      "SELECT u.* FROM users u LEFT JOIN profiles p ON p.name=u.name WHERE u.name NOT LIKE 'google:%' AND ((u.name=? AND (p.email IS NULL OR p.email=?)) OR p.email=? OR p.username=?)",
    ).get(login, login, login, login);
  }
  function get(name) {
    if (!name || name === "@admin") return null;
    ensure(name);
    const profile = sql("SELECT * FROM profiles WHERE name=?").get(name);
    const google = name.startsWith("google:");
    const email = google
      ? sql("SELECT email FROM google_identity WHERE name=?").get(name)?.email
      : profile.email;
    return {
      displayName: profile.display_name,
      username: profile.username || "",
      email: email || "",
      provider: google ? "google" : "email",
    };
  }
  app.use("/account", (q, r, next) => {
    check(
      q.user && q.user !== "@admin",
      "Sign in with your player account",
      401,
    );
    next();
  });
  const limit = rateLimit({ limit: 15, windowMs: 600000 });
  app.post("/account/profile", limit, (q, r) => {
    ensure(q.user);
    const displayName =
      typeof q.body.displayName === "string" ? q.body.displayName.trim() : "";
    const username = normalize(q.body.username);
    check(
      displayName.length <= 60,
      "Display name must be 60 characters or fewer.",
    );
    check(
      !username || /^[a-z0-9_]{3,24}$/.test(username),
      "Username must be 3–24 letters, numbers or underscores.",
    );
    check(
      !username || available(username, q.user),
      "Username is already in use.",
      409,
    );
    sql("UPDATE profiles SET display_name=?,username=? WHERE name=?").run(
      displayName,
      username || null,
      q.user,
    );
    r.json(get(q.user));
  });
  app.post("/account/security", limit, async (q, r) => {
    check(
      !q.user.startsWith("google:"),
      "Manage your Google password and email in your Google Account.",
    );
    const password = q.body.currentPassword;
    check(
      typeof password === "string" &&
        password.length >= 12 &&
        password.length <= 256,
      "Enter your current password.",
    );
    const user = sql("SELECT * FROM users WHERE name=?").get(q.user);
    const hash = await derive(password, user.salt, 64);
    check(
      crypto.timingSafeEqual(hash, user.hash),
      "Current password is incorrect.",
      403,
    );
    const email = normalize(q.body.email);
    const nextPassword = q.body.newPassword;
    check(
      email.length <= 254 && emailPattern.test(email),
      "Enter a valid email.",
    );
    check(
      !nextPassword ||
        (typeof nextPassword === "string" &&
          nextPassword.length >= 12 &&
          nextPassword.length <= 256),
      "Use a password with 12–256 characters.",
    );
    let salt = user.salt,
      nextHash = user.hash;
    if (nextPassword) {
      salt = crypto.randomBytes(32).toString("hex");
      nextHash = await derive(nextPassword, salt, 64);
    }
    // Recheck after the asynchronous password work before making one atomic update.
    db.exec("BEGIN IMMEDIATE");
    try {
      const current = sql("SELECT hash FROM users WHERE name=?").get(q.user);
      check(
        crypto.timingSafeEqual(current.hash, user.hash),
        "Credentials changed. Sign in again.",
        409,
      );
      check(available(email, q.user), "Email is already in use.", 409);
      ensure(q.user);
      sql("UPDATE profiles SET email=? WHERE name=?").run(email, q.user);
      sql("UPDATE users SET salt=?,hash=? WHERE name=?").run(
        salt,
        nextHash,
        q.user,
      );
      sql("DELETE FROM activations WHERE name=?").run(q.user);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    for (const [id, session] of sessions)
      if (session.name === q.user) sessions.delete(id);
    revoke(q.user);
    signIn(q, r, q.user);
    r.json(get(q.user));
  });
  return { get, ensure, available, findUser };
};
