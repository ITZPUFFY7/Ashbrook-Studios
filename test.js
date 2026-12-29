const fs = require("fs"),
  path = require("path"),
  test = require("node:test"),
  assert = require("node:assert/strict");
const dir = (process.env.DATA_DIR = fs.mkdtempSync(
  path.join(require("os").tmpdir(), "store-"),
));
process.env.ORIGIN = "http://localhost:3210";
process.env.PORT = "3210";
process.env.STRIPE_SECRET_KEY = "sk_test_mock";
process.env.STRIPE_WEBHOOK_SECRET = "mock";
process.env.GOOGLE_CLIENT_ID = "test.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "mock";
const app = require("./server"),
  agent = () =>
    require("supertest")
      .agent(app)
      .set("Host", "localhost:3210")
      .set("Origin", process.env.ORIGIN);
test("release and entitlement flow", async () => {
  let a = agent(),
    p = agent(),
    z = new (require("adm-zip"))();
  for (let name of ["Game.exe", "Game_Data/test", "UnityPlayer.dll"])
    z.addFile(name, Buffer.from("fixture"));
  await p.post("/manage/game").send({}).expect(403);
  await a
    .post("/auth")
    .send({
      action: "admin",
      password: fs.readFileSync(path.join(dir, "admin-key.txt"), "utf8"),
    })
    .expect(200);
  const upload = (v, b = z.toBuffer()) =>
    a
      .post("/manage/upload/1")
      .field("version", v)
      .field("latest", "on")
      .attach("build", b, "game.zip");
  await a
    .post("/manage/game")
    .send({ id: 1, title: "A", price: 0 })
    .expect(200);
  await upload("bad", Buffer.from("bad")).expect(400);
  await upload("1").expect(200);
  await upload("1").expect(400);
  await p.get("/download/1").expect(200);
  await a
    .post("/manage/game")
    .send({ id: 1, title: "A", price: 99 })
    .expect(200);
  await a.post("/manage/game").send({ title: "B", price: 199 }).expect(200);
  await p
    .post("/auth")
    .send({
      name: "tester@example.com",
      password: "abcxyz123456789",
      action: "register",
    })
    .expect(200);
  await p.get("/download/1").expect(403);
  let payload = JSON.stringify({
    object: "event",
    livemode: false,
    type: "checkout.session.completed",
    data: {
      object: {
        id: "fixture",
        currency: "usd",
        amount_total: 99,
        payment_status: "paid",
        metadata: {
          store: process.env.ORIGIN,
          game: "1",
          price: "99",
          name: "tester@example.com",
        },
      },
    },
  });
  let sig = require("stripe")("sk_test_mock").webhooks.generateTestHeaderString(
    { payload, secret: "mock" },
  );
  for (let s of ["bad", sig, sig])
    await p
      .post("/webhook")
      .set("stripe-signature", s)
      .type("json")
      .send(payload)
      .expect(s === "bad" ? 400 : 200);
  await upload("2").expect(200);
  await p.get("/download/3").expect(200);
  await agent().get("/download/3").expect(403);
  await a.post("/manage/build/1").send({ action: "hide" }).expect(200);
  await p.get("/download/1").expect(404);
  let { games } = (await p.get("/api/v1/store")).body;
  assert.equal(games.length, 2);
  assert.equal(games[0].latest, 3);
  assert.equal(games[0].builds.length, 1);
});
test("Google login redirect and invalid state", async () => {
  const a = agent();
  await a
    .get("/auth/google/callback?code=x&state=invalid")
    .expect("Location", "/#library/error");
  const start = await a.get("/auth/google").expect(302);
  const uri = new URL(start.headers.location);
  assert.equal(uri.hostname, "accounts.google.com");
  assert.equal(uri.searchParams.get("code_challenge_method"), "S256");
});
test("Google callback creates only player sessions", async (t) => {
  const proto = require("google-auth-library").OAuth2Client.prototype;
  t.mock.method(proto, "getToken", async () => ({
    tokens: { id_token: "fixture" },
  }));
  let verified = false;
  t.mock.method(proto, "verifyIdToken", async () => ({
    getPayload: () => ({
      sub: "123456",
      email: "test@example.com",
      email_verified: verified,
    }),
  }));
  const a = agent();
  for (const ok of [false, true, true]) {
    verified = ok;
    const start = await a.get("/auth/google").expect(302);
    const state = new URL(start.headers.location).searchParams.get("state");
    await a
      .get("/auth/google/callback?code=x&state=" + state)
      .expect("Location", ok ? "/#library" : "/#library/error");
    assert.equal(
      (await a.get("/api/v1/store")).body.user,
      ok ? "Google player" : undefined,
    );
    await a.post("/manage/game").send({}).expect(403);
  }
  const pair = (await agent().post("/device/start").send({})).body;
  await a.post("/connect").send({ code: pair.code }).expect(403);
  const previousTesters = process.env.ALPHA_TESTERS;
  t.after(() => {
    if (previousTesters === undefined) delete process.env.ALPHA_TESTERS;
    else process.env.ALPHA_TESTERS = previousTesters;
  });
  process.env.ALPHA_TESTERS = "test@example.com";
  await a
    .post("/account/profile")
    .send({ displayName: "Google tester", username: "google_tester" })
    .expect(200);
  const googleProfile = (await a.get("/api/v1/store")).body.account;
  assert.equal(googleProfile.provider, "google");
  assert.equal(googleProfile.email, "test@example.com");
  await a
    .post("/account/security")
    .send({
      email: "elsewhere@example.com",
      currentPassword: "pretend-password-123",
    })
    .expect(400);
  await a.post("/connect").send({ code: pair.code }).expect(200);
  const approved = (await agent().post("/device/poll").send(pair)).body;
  assert.match(approved.ticket, /^[a-f0-9]{64}$/);
});
test("Still Open alpha ownership and cloud save separation", async () => {
  const admin = agent(),
    a = agent(),
    b = agent(),
    password = "fixture-password-long";
  await admin
    .post("/auth")
    .send({
      action: "admin",
      password: fs.readFileSync(path.join(dir, "admin-key.txt"), "utf8"),
    })
    .expect(200);
  for (let [i, client] of [a, b].entries()) {
    const name = "player" + i + "@example.com";
    await client
      .post("/auth")
      .send({ action: "register", name, password })
      .expect(200);
    const { code } = (await client.post("/device/start").send({})).body;
    await client.post("/connect").send({ code }).expect(403);
    await admin.post("/manage/tester").send({ name }).expect(200);
  }
  async function pair(client) {
    const pair = (await agent().post("/device/start").send({})).body;
    await agent()
      .post("/device/poll")
      .send({ ...pair, secret: "wrong" })
      .expect(403);
    await client.post("/connect").send({ code: pair.code }).expect(200);
    const state = (await agent().post("/device/poll").send(pair).expect(200))
      .body;
    await agent().post("/device/poll").send(pair).expect(403);
    return state;
  }
  const first = await pair(a),
    entries = [
      {
        key: "StillOpen.Checkpoint",
        value: JSON.stringify({ day: 1, scene: "Register", paid: 2 }),
      },
      {
        key: "StillOpen.Checkpoint.2",
        value: JSON.stringify({ day: 2, scene: "Return", paid: 5 }),
      },
      {
        key: "StillOpen.Checkpoint.3",
        value: JSON.stringify({ day: 3, scene: "Kitchen", paid: 8 }),
      },
    ];
  const save = () =>
    agent()
      .post("/device/save")
      .set("Authorization", "Bearer " + first.ticket)
      .send({ revision: 0, entries });
  await save().expect(200);
  await save().expect(409);
  assert.deepEqual((await pair(b)).entries, []);
  assert.deepEqual((await pair(a)).entries, entries);
  await admin
    .post("/manage/tester")
    .send({ name: "player0@example.com", remove: true })
    .expect(200);
  await save().expect(403);
  const setup = Buffer.from("MZfixtureNullsoftInst");
  await admin
    .post("/manage/upload/1")
    .field("version", "3")
    .field("latest", "on")
    .attach("build", setup, "StillOpen-Setup.exe")
    .expect(200);
  const id = (await b.get("/api/v1/store")).body.games[0].latest;
  await b
    .get("/download/" + id)
    .expect("Content-Disposition", /Setup.exe/)
    .expect(200);
  await a.get("/download/" + id).expect(403);
});

test("activation survives server reload and signout revokes cloud access", async () => {
  const admin = agent(),
    player = agent(),
    name = "offline@example.com";
  await admin
    .post("/auth")
    .send({
      action: "admin",
      password: fs.readFileSync(path.join(dir, "admin-key.txt"), "utf8"),
    })
    .expect(200);
  await player
    .post("/auth")
    .send({ action: "register", name, password: "offline-fixture-password" })
    .expect(200);
  await admin.post("/manage/tester").send({ name }).expect(200);
  const pair = (await agent().post("/device/start").send({})).body;
  await player.post("/connect").send({ code: pair.code }).expect(200);
  const activation = (await agent().post("/device/poll").send(pair)).body;
  assert.match(activation.account, /^[a-f0-9]{64}$/);
  delete require.cache[require.resolve("./server")];
  const restarted = require("./server");
  const client = () =>
    require("supertest")
      .agent(restarted)
      .set("Host", "localhost:3210")
      .set("Origin", process.env.ORIGIN);
  const authorized = () =>
    client()
      .post("/device/state")
      .set("Authorization", "Bearer " + activation.ticket);
  await authorized().send({}).expect(200);
  const entries = [{ key: "StillOpen.Checkpoint", value: "x".repeat(2000) }];
  await client()
    .post("/device/save")
    .set("Authorization", "Bearer " + activation.ticket)
    .send({ revision: 0, entries })
    .expect(200);
  assert.deepEqual((await authorized().send({})).body.entries, entries);
  await client()
    .post("/device/save")
    .set("Authorization", "Bearer " + activation.ticket)
    .send({ revision: 0, entries })
    .expect(409);
  await client()
    .post("/device/signout")
    .set("Authorization", "Bearer " + activation.ticket)
    .send({})
    .expect(200);
  await authorized().send({}).expect(403);
});

test("profile and credential changes preserve ownership and saves", async () => {
  const request = () =>
    require("supertest")
      .agent(app)
      .set("Host", "localhost:3210")
      .set("Origin", process.env.ORIGIN);
  await request()
    .post("/account/profile")
    .send({ username: "blocked" })
    .expect(401);
  const a = request(),
    other = request(),
    taken = request(),
    password = "initial-password-123";
  const name = "settings@example.com";
  await a
    .post("/auth")
    .send({ action: "register", name, password })
    .expect(200);
  await other
    .post("/auth")
    .send({ action: "login", name, password })
    .expect(200);
  await taken
    .post("/auth")
    .send({ action: "register", name: "taken@example.com", password })
    .expect(200);
  const { DatabaseSync } = require("node:sqlite");
  const database = new DatabaseSync(path.join(dir, "store.db"));
  database
    .prepare("INSERT INTO purchases VALUES(?,?,?)")
    .run(name, 1, "settings-fixture");
  database
    .prepare("INSERT INTO progress(name,data) VALUES(?,?)")
    .run(
      name,
      JSON.stringify([{ key: "StillOpen.Checkpoint", value: "saved" }]),
    );
  await a
    .post("/account/profile")
    .send({ displayName: "Jamie", username: "jamie_test" })
    .expect(200);
  await taken
    .post("/account/profile")
    .send({ username: "JAMIE_TEST" })
    .expect(409);
  const pair = (await request().post("/device/start").send({})).body;
  await a.post("/connect").send({ code: pair.code }).expect(200);
  const activation = (await request().post("/device/poll").send(pair)).body;
  await a
    .post("/account/security")
    .send({
      email: "new@example.com",
      currentPassword: "wrong-password-123",
      newPassword: "updated-password-123",
    })
    .expect(403);
  await a
    .post("/account/security")
    .send({ email: "taken@example.com", currentPassword: password })
    .expect(409);
  await a
    .post("/account/security")
    .send({
      email: "NEW@example.com",
      currentPassword: password,
      newPassword: "updated-password-123",
    })
    .expect(200);
  const state = (await a.get("/api/v1/store")).body;
  assert.equal(state.account.email, "new@example.com");
  assert.equal(state.account.username, "jamie_test");
  assert.equal(state.games[0].owned, true);
  assert.equal((await other.get("/api/v1/store")).body.user, undefined);
  await request()
    .post("/device/state")
    .set("Authorization", "Bearer " + activation.ticket)
    .send({})
    .expect(403);
  await request()
    .post("/auth")
    .send({ action: "login", name, password: "updated-password-123" })
    .expect(401);
  await request()
    .post("/auth")
    .send({ action: "login", name: "new@example.com", password })
    .expect(401);
  await request()
    .post("/auth")
    .send({
      action: "login",
      name: "new@example.com",
      password: "updated-password-123",
    })
    .expect(200);
  await request()
    .post("/auth")
    .send({
      action: "login",
      name: "JAMIE_TEST",
      password: "updated-password-123",
    })
    .expect(200);
  assert.equal(
    JSON.parse(
      database.prepare("SELECT data FROM progress WHERE name=?").get(name).data,
    )[0].value,
    "saved",
  );
  assert.equal(
    database.prepare("SELECT name FROM purchases WHERE name=?").get(name).name,
    name,
  );
  database.close();
});
test("test checkout supports GitHub installers and uses the server price", async (t) => {
  const prototype =
    require("stripe")("sk_test_fixture").checkout.sessions.constructor
      .prototype;
  let checkout;
  t.mock.method(prototype, "create", async (options) => {
    checkout = options;
    return { url: "https://checkout.stripe.com/c/pay/fixture" };
  });
  const admin = agent(),
    player = agent();
  await admin
    .post("/auth")
    .send({
      action: "admin",
      password: fs.readFileSync(path.join(dir, "admin-key.txt"), "utf8"),
    })
    .expect(200);
  const game = await admin
    .post("/manage/game")
    .send({
      title: "Checkout fixture",
      price: 99,
      downloadUrl: "https://example.com/fixture.exe",
    })
    .expect(200);
  await agent()
    .post("/buy/" + game.text)
    .send({ price: 1 })
    .expect(400);
  await player
    .post("/auth")
    .send({
      action: "register",
      name: "checkout@example.com",
      password: "checkout-test-password",
    })
    .expect(200);
  await player
    .post("/buy/" + game.text)
    .send({ price: 1 })
    .expect(200);
  assert.equal(checkout.line_items[0].price_data.unit_amount, 99);
  assert.equal(checkout.metadata.game, game.text);
  assert.equal(checkout.metadata.name, "checkout@example.com");
  assert.equal(checkout.success_url, process.env.ORIGIN + "/#library/paid");
  assert.deepEqual(checkout.allowed_payment_method_types, ["card"]);
});
test("checkout reports Stripe errors without exposing keys", async (t) => {
  const prototype =
    require("stripe")("sk_test_fixture").checkout.sessions.constructor
      .prototype;
  const player = agent();
  await player
    .post("/auth")
    .send({
      action: "register",
      name: "error-report@example.com",
      password: "error-report-password",
    })
    .expect(200);
  t.mock.method(prototype, "create", async () => {
    throw Object.assign(
      Error("Invalid API Key provided: sk_test_secret_fixture"),
      { type: "StripeAuthenticationError" },
    );
  });
  const result = await player.post("/buy/1").send({}).expect(502);
  assert(result.text.includes("Stripe rejected"));
  assert(!result.text.includes("sk_test_secret_fixture"));
});
test("browser sign-in survives server reload and respects logout and expiry", async () => {
  const player = agent();
  await player
    .post("/auth")
    .send({
      action: "register",
      name: "remember@example.com",
      password: "remember-test-password",
    })
    .expect(200);
  const login = await player
    .post("/auth")
    .send({
      action: "login",
      name: "remember@example.com",
      password: "remember-test-password",
    })
    .expect(200);
  const cookie = login.headers["set-cookie"]
    .find((value) => value.startsWith("sid="))
    .split(";")[0];
  assert(login.headers["set-cookie"][0].includes("HttpOnly"));
  assert(login.headers["set-cookie"][0].includes("Max-Age=2592000"));
  delete require.cache[require.resolve("./server")];
  const restarted = require("./server");
  const browser = () =>
    require("supertest")
      .agent(restarted)
      .set("Host", "localhost:3210")
      .set("Origin", process.env.ORIGIN)
      .set("Cookie", cookie);
  assert.equal(
    (await browser().get("/api/v1/store")).body.user,
    "remember@example.com",
  );
  const database = new (require("node:sqlite").DatabaseSync)(
    path.join(dir, "store.db"),
  );
  const hash = require("node:crypto")
    .createHash("sha256")
    .update(cookie.slice(4))
    .digest("hex");
  assert(
    database
      .prepare("SELECT token_hash FROM web_sessions WHERE token_hash=?")
      .get(hash),
  );
  assert.notEqual(hash, cookie.slice(4));
  await browser()
    .post("/auth")
    .send({
      action: "login",
      name: "remember@example.com",
      password: "incorrect-test-password",
    })
    .expect(401);
  assert.equal(
    (await browser().get("/api/v1/store")).body.user,
    "remember@example.com",
  );
  await browser().post("/auth").send({ action: "logout" }).expect(200);
  assert.equal((await browser().get("/api/v1/store")).body.user, undefined);
  const again = await player
    .post("/auth")
    .send({
      action: "login",
      name: "remember@example.com",
      password: "remember-test-password",
    })
    .expect(200);
  const expiredCookie = again.headers["set-cookie"][0].split(";")[0];
  database
    .prepare("UPDATE web_sessions SET expires=? WHERE name=?")
    .run(Date.now() - 1, "remember@example.com");
  const expired = require("supertest")(restarted)
    .get("/api/v1/store")
    .set("Host", "localhost:3210")
    .set("Cookie", expiredCookie);
  assert.equal((await expired).body.user, undefined);
  database.close();
});
