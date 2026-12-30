const $ = (s) => document.querySelector(s),
  dialog = $("dialog"),
  esc = (s) =>
    String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
const icons = {
  arrow: "M4 12h16m-7-7 7 7-7 7",
  user: "M4 21v-2a8 6 0 0 1 16 0v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  windows: "M2 3h9v8H2zM14 3h8v8h-8zM2 14h9v8H2zM14 14h8v8h-8z",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2",
  library: "M3 4v16M8 4v16M13 4v16M17 4l4 16",
};
const icon = (k) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[k]}" ${k === "windows" ? 'fill="currentColor" stroke="none"' : ""}/></svg>`;
let games, user, account, google, admin, page, id;
function recentAccounts() {
  try {
    const saved = JSON.parse(localStorage.getItem("ashbrook.accounts") || "[]");
    return Array.isArray(saved)
      ? saved
          .filter(
            (item) =>
              typeof item.email === "string" &&
              typeof item.label === "string" &&
              ["google", "email"].includes(item.provider),
          )
          .slice(0, 4)
      : [];
  } catch {
    return [];
  }
}
function accountMenu() {
  if (!user)
    return `<button data-login="login">${icon("user")}Sign in</button>`;
  const label = admin
    ? "Studio admin"
    : account?.displayName ||
      account?.username ||
      account?.email ||
      "My account";
  const saved = recentAccounts();
  return `<details class="account-menu"><summary>${icon("user")}<span>${esc(label)}</span><span aria-hidden="true">⌄</span></summary>
    <div class="account-popover"><p>${esc(label)}<small>${esc(admin ? "Studio access" : account?.email)}</small></p>
    ${admin ? '<a href="#admin">Studio dashboard</a>' : '<a href="#settings">Account settings</a><a href="#library">My library</a>'}
    <button data-switch-account>Use another account</button>
    ${saved.length ? '<small class="account-label">Accounts on this browser</small>' : ""}
    ${saved.map((entry, i) => `<button data-saved-account="${i}"><span>${esc(entry.label)}</span><small>${entry.provider === "google" ? "Google" : esc(entry.email)}</small></button>`).join("")}
    <button data-login="logout">Sign out</button></div></details>`;
}
function settingsPage() {
  if (!account) return login("login");
  return `<div class="settings-title"><a class="back" href="#">‹ Game library</a><h1>Account settings</h1></div>
    <div class="grid settings-grid"><form data-task="account-profile"><h2>Your profile</h2>
    <label>Display name<input name="displayName" maxlength="60" autocomplete="nickname" value="${esc(account.displayName)}"></label>
    <label>Username<input name="username" minlength="3" maxlength="24" pattern="[A-Za-z0-9_]{3,24}" autocomplete="username" value="${esc(account.username)}"></label>
    <small>Use 3–24 letters, numbers or underscores. Your username also works for email account sign-in.</small>
    <button class="primary">Save profile</button><p class="form-feedback" role="status" aria-live="polite"></p></form>
    ${
      account.provider === "google"
        ? `<section class="settings-card"><h2>Google sign-in</h2><p>${esc(account.email)}</p><p>Your Google Account manages your email and password.</p>
    <a class="btn" href="https://myaccount.google.com/security" target="_blank" rel="noopener noreferrer">Open Google Account settings ↗</a></section>`
        : `<form data-task="account-security"><h2>Email and password</h2>
    <label>Sign-in email<input required name="email" type="email" maxlength="254" autocomplete="email" value="${esc(account.email)}"></label>
    <label>Current password<input required name="currentPassword" type="password" minlength="12" maxlength="256" autocomplete="current-password"></label>
    <label>New password<input name="newPassword" type="password" minlength="12" maxlength="256" autocomplete="new-password"></label>
    <label>Confirm new password<input name="confirmPassword" type="password" minlength="12" maxlength="256" autocomplete="new-password"></label>
    <small>Use an email address you control. Email changes take effect immediately. Leave the new password fields empty to keep your current password. Saving signs out other website sessions and game cloud sessions. Offline play continues on activated PCs.</small>
    <button class="primary">Save sign-in details</button><p class="form-feedback" role="status" aria-live="polite"></p></form>`
    }</div>`;
}
async function post(url, data) {
  let opt =
      data instanceof FormData
        ? { body: data }
        : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          },
    r = await fetch(url, { method: "POST", ...opt }),
    t = await r.text();
  if (!r.ok) throw Error(t);
  return t;
}
const art = (g) => (g.cover ? `<img src="${esc(g.cover)}" alt="">` : "");
const latest = (g) => g.builds.find((b) => b.id === g.latest);
function cta(g, b = latest(g)) {
  if (b?.macUrl)
    return `<a class="btn primary" href="${esc(b.url)}" download>${icon("download")} Windows 11 · v${esc(b.version)}</a><a class="btn primary" href="${esc(b.macUrl)}" download>${icon("download")} macOS (${b.macUniversal ? "Intel + Apple silicon" : "Apple silicon"}) · v${esc(b.version)}</a>`;
  if (b?.external)
    return `<a class="btn primary" href="${esc(b.url)}" download>${icon("download")} Download v${esc(b.version)}</a>`;
  if (!b && g.downloadUrl)
    return `<a class="btn primary" href="${esc(g.downloadUrl)}" download>${icon("download")} Download setup.exe</a>`;
  if (!b) return '<span class="tag">First build pending</span>';
  return `<a class="btn primary" href="/download/${b.id}">${icon("download")} Download v${esc(b.version)}</a>`;
}
const isStillOpen = (game) => game.title === "Still Open";

function aboutPage() {
  const game = games.find(isStillOpen);
  return `<section class="grid creator">
    <div>
      <h1>Jamie Tan</h1>
      <p>Ashbrook Studios is fully owned and operated by Jamie Tan.</p>
      <p>Hi, I’m Jamie! I created <em>Still Open</em> in Unity.</p>
      <p>I wanted you to get to know the regulars at Pine Ridge Market. After a few shifts, you can tell who’s going to ask about Emily’s family and who just wants to pay and go home.</p>
      <p>Then a stranger asks how long it takes you to walk home. I wanted that one question to stay with you all the way down County Road 8.</p>
      ${game ? `<a class="btn primary" href="#game/${game.id}">View Still Open ${icon("arrow")}</a>` : ""}
    </div>
    <img src="/screenshots/counter.png" alt="Emily’s view of Pine Ridge Market from the checkout counter" />
  </section>`;
}

function card(g) {
  return `<a class="entry" href="#game/${g.id}"><div>${art(g)}<div><h3>${esc(g.title)}</h3><small>${esc(g.genre)}${isStillOpen(g) ? " · Made by Jamie Tan" : ""}</small></div></div><span>${icon("windows")} Windows 11${latest(g)?.macUrl ? " + macOS" : ""}</span><span>${esc(g.stage)} ${latest(g) ? "· v" + esc(latest(g).version) : ""}</span><em>Free to play</em><span class="go">›</span></a>`;
}
function catalog() {
  return `<div class="intro"><h1>Game library</h1><label class="search"><svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg><input type="search" placeholder="Search games" aria-label="Search games"></label></div><div class="tools"><small id="total"></small></div><section class="list"><div class="head"><span>Game</span><span>Platform</span><span>Release</span><span>Access</span></div><div id="results"></div></section>`;
}
function filter() {
  const s = $(".search input").value.toLowerCase();
  let rows = games.filter((g) =>
    (g.title + " " + g.genre).toLowerCase().includes(s),
  );
  $("#total").textContent =
    rows.length + (rows.length === 1 ? " game" : " games");
  $("#results").innerHTML =
    rows.map(card).join("") ||
    '<p class="none">No games match your filters.</p>';
}
document.oninput = (e) => {
  if (e.target.type === "search") filter();
};

function release(g, b, manage = false) {
  return `<article><div class="row"><h3>${esc(g.title)} · v${esc(b.version)}</h3>${b.id === g.latest ? "<strong>Latest</strong>" : b.hidden ? "Hidden" : ""}</div><small>${new Date(b.date).toLocaleString()} · ${(b.size / 1048576).toFixed(2)} MB · Windows ${b.installer ? "installer (.exe)" : "ZIP"}${b.macSize ? " · " + (b.macSize / 1048576).toFixed(2) + " MB · macOS ZIP" : ""}</small><p>${esc(b.notes)}</p>${manage ? `<div class="actions">${["notes", ...(b.hidden ? ["restore", "delete"] : b.id === g.latest ? [] : ["latest", "hide"])].map((a) => `<button data-build="${b.id}" data-action="${a}">${a === "latest" ? "Make latest" : a === "notes" ? "Edit notes" : a}</button>`).join("")}</div>` : `<div class="actions">${cta(g, b)}</div>`}</article>`;
}
function feed(list, short = false) {
  let rows = list
    .flatMap((g) => g.builds.filter((b) => !b.hidden).map((b) => ({ g, b })))
    .sort((a, b) => b.b.date - a.b.date);
  return rows.length
    ? rows
        .slice(0, short ? 1 : undefined)
        .map(({ g, b }) => release(g, b))
        .join("")
    : `<article class="empty">${icon("clock")}<div><h3>Waiting for the first build</h3><small>Release notes and downloads will appear here.</small></div></article>`;
}
function versionHistory(game) {
  const builds = game.builds
    .filter((build) => !build.hidden)
    .sort((a, b) => b.date - a.date);
  if (!builds.length) return feed([game]);
  const current = builds.find((build) => build.id === game.latest) || builds[0];
  const previous = builds.filter((build) => build.id !== current.id);
  return (
    release(game, current) +
    (previous.length
      ? `<details class="versions"><summary><span>Versions</span><small>${previous.length} previous ${previous.length === 1 ? "release" : "releases"}</small><span class="versions-arrow" aria-hidden="true">⌄</span></summary><div class="versions-list">${previous.map((build) => release(game, build)).join("")}</div></details>`
      : "")
  );
}
function login(action) {
  const admin = action === "admin",
    register = action === "register",
    title = admin ? "Studio admin" : register ? "Create account" : "Sign in";
  return `<form data-task="${action}"><h2>${title}</h2>${admin ? "" : `${google ? '<a class="btn google" href="/auth/google">Continue with Google</a>' : '<button type="button" disabled>Google sign-in · Coming soon</button>'}<small class="or">or use your email</small><label>${register ? "Email address" : "Email or username"}<input required name="name" type="${register ? "email" : "text"}" autocomplete="username" placeholder="${register ? "you@example.com" : "Email or username"}"></label>`}<label>${admin ? "Studio admin password" : "Ashbrook password"}<input required type="password" name="password" minlength="12" maxlength="256" autocomplete="${register ? "new-password" : "current-password"}"></label>${register ? "<small>Choose a new password with at least 12 characters. Never use your email password.</small>" : ""}<button class="primary">${admin ? "Sign in" : title}</button>${admin ? "" : `<button type="button" data-login="${register ? "login" : "register"}">${register ? "Sign in instead" : "Create account"}</button><small>Use the same sign-in method each time to access your library.</small>`}</form>`;
}

function dashboard(g) {
  const field = (k, label, multi = false) =>
    `<label>${label}${multi ? `<textarea name="${k}">${esc(k === "shots" ? g?.shots.join("\n") : g?.[k])}</textarea>` : `<input name="${k}" value="${esc(g?.[k])}">`}</label>`;
  return `<h2>Studio dashboard</h2><div class="actions">${games.map((x) => `<a class="btn ${g === x ? "primary" : ""}" href="#admin/${x.id}">${esc(x.title)}</a>`).join("")}<a href="#admin/new" class="btn">+ Add game</a></div><div class="grid"><form data-task="game"><h3>Game details</h3><input type="hidden" name="id" value="${g?.id || ""}">${field("title", "Title")}${field("genre", "Genre")}${field("stage", "Development stage")}${field("description", "Description", true)}${field("requirements", "System requirements", true)}${field("downloadUrl", "Setup download URL · public GitHub release asset")}${field("cover", "Cover image URL")}${field("shots", "Screenshots · one HTTPS URL per line", true)}${field("trailer", "Trailer · direct HTTPS MP4 URL")}<button class="primary">Save game</button></form><div>${
    g
      ? `<form data-task="upload"><h3>Publish Windows build</h3><label>Version<input required name="version" placeholder="0.1.0"></label><label>Patch notes<textarea name="notes"></textarea></label><label>Setup.exe or complete ZIP · up to 4 GiB<input type="file" accept=".zip,.exe" name="build" required></label><label><input type="checkbox" checked name="latest"> Set as latest</label><button class="primary">Upload and publish</button></form>${g.builds
          .filter((b) => !b.external)
          .map((b) => release(g, b, true))
          .join("")}`
      : ""
  }</div></div>`;
}
async function render() {
  dialog.close();
  ({ games, user, account, google } = await (
    await fetch("/api/v1/store")
  ).json());
  try {
    const response = await fetch("/downloads.json");
    if (response.ok) {
      const downloads = await response.json();
      for (const game of games) {
        const release = downloads[String(game.id)];
        if (
          release?.url &&
          URL.canParse(release.url) &&
          new URL(release.url).protocol === "https:"
        ) {
          game.downloadUrl = release.url;
          const history = Array.isArray(release.history)
            ? release.history
            : [release];
          for (const item of history) {
            if (
              !item.version ||
              !Number.isFinite(Date.parse(item.date)) ||
              !Number.isFinite(item.size) ||
              !URL.canParse(item.url) ||
              new URL(item.url).protocol !== "https:" ||
              game.builds.some((build) => build.version === item.version)
            )
              continue;
            game.builds.push({
              id: "external-" + item.version,
              version: item.version,
              date: Date.parse(item.date),
              size: item.size,
              macSize: item.macSize,
              macUniversal: item.macUniversal === true,
              notes: item.notes || "",
              url: item.url,
              macUrl: URL.canParse(item.macUrl) && new URL(item.macUrl).protocol === "https:" ? item.macUrl : null,
              installer: true,
              external: true,
              hidden: false,
            });
          }
          const newest = game.builds
            .filter((build) => !build.hidden)
            .sort((a, b) => b.date - a.date)[0];
          if (newest?.external) game.latest = newest.id;
        }
      }
    }
  } catch {
    // The optional file does not affect existing managed downloads.
  }
  admin = user === "@admin";
  if (account?.email) {
    try {
      const entry = {
        email: account.email,
        label: account.displayName || account.username || account.email,
        provider: account.provider,
      };
      localStorage.setItem(
        "ashbrook.accounts",
        JSON.stringify(
          [
            entry,
            ...recentAccounts().filter(
              (item) =>
                item.email !== entry.email || item.provider !== entry.provider,
            ),
          ].slice(0, 4),
        ),
      );
    } catch {}
  }
  [page, id] = location.hash.slice(1).split("/");
  let g = games.find((x) => x.id == id) || games[0];
  $("header").innerHTML =
    `<div class="wrap row"><a class="logo" href="#">Ashbrook <span>Studios</span></a><nav>${[
      ["", "Games"],
      ["updates", "Updates"],
      ["about", "About"],
      ["library", "My library"],
    ]
      .map(
        ([k, v]) =>
          `<a class="${k === page || (!k && ["game", "history"].includes(page)) ? "active" : ""}" href="#${k}">${k === "library" ? icon("library") : ""}${v}</a>`,
      )
      .join("")}</nav>${accountMenu()}</div>`;
  if (page === "connect") sessionStorage.setItem("linkGame", "1");
  if (page === "library" && user && sessionStorage.getItem("linkGame")) {
    location.hash = "connect";
    return;
  }
  if (page !== "connect") sessionStorage.removeItem("linkGame");
  let body = "";
  if (page === "settings")
    body = admin
      ? "Sign in with a player account to edit your profile."
      : settingsPage();
  else if (page === "connect")
    body = admin
      ? "Sign out of admin and sign in with your player account."
      : !user
        ? login("login")
        : `<form data-task="connect"><h2>Link Still Open</h2><p>Signed in as ${esc(account?.displayName || account?.username || account?.email || user)}. Enter the code displayed by your game. Only link a game running on your own PC.</p><label>Game code<input required name="code" autocomplete="off" maxlength="10" minlength="10"></label><button class="primary">Play with this account</button></form>`;
  else if (page === "linked")
    body = "<h2>Game connected</h2><p>Return to Still Open to play.</p>";
  else if (page === "admin")
    body = admin ? dashboard(id === "new" ? null : g) : login("admin");
  else if (page === "library")
    body =
      "<h2>My library</h2>" +
      (id === "error"
        ? "<p>Google sign-in did not finish. Please try again.</p>"
        : "") +
      (admin
        ? "Sign out of admin to use a player account."
        : !user
          ? login("login")
          : "<p>Play for free. Use this account in the game to return to your three save slots.</p>" +
            games.map(card).join(""));
  else if (page === "updates") body = "<h2>All updates</h2>" + feed(games);
  else if (page === "about") body = aboutPage();
  else if (page === "history")
    body = `<a href="#game/${g.id}">← ${esc(g.title)}</a><h2>Version history</h2>${versionHistory(g)}`;
  else if (page === "game")
    body = `<a class="back" href="#">‹ Game library</a><div class="intro"><div><h1>${esc(g.title)}</h1>${isStillOpen(g) ? '<a class="byline" href="#about">Made by Jamie Tan</a>' : ""}</div><div class="actions">${g.trailer ? `<button data-video="${g.id}">Watch trailer</button>` : ""}${cta(g)}</div></div><div class="meta">${esc(g.genre)} · ${esc(g.stage)} · Windows 11${latest(g)?.macUrl ? " + macOS" : ""} · Free to play</div><p>Download for free. Sign in with your own Ashbrook account to play. Each account has three separate save slots. After the first online sign-in, you can play offline.</p>${gallery(g)}<div class="grid"><div>${g.cover ? `<div class="shot">${art(g)}</div>` : ""}<h2>About the game</h2>${g.stage === "Unfinished Alpha" ? '<p class="development-notice">Highly unstable. Expect frequent bugs, crashes, and incomplete features.</p>' : ""}<p>${esc(g.description)}</p><h3>System requirements</h3><p>${latest(g)?.macUrl ? `Windows 11 (64-bit) or macOS 12 or later on ${latest(g).macUniversal ? "Intel or Apple silicon" : "Apple silicon"}. Internet is required for the first sign-in.` : esc(g.requirements)}</p></div><div><h2>Version history</h2>${versionHistory(g)}</div></div>`;
  else body = catalog();
  $("main").innerHTML = '<div class="wrap inner">' + body + "</div>";
  if ($("#results")) filter();
}

const defaultScreenshots = [
  ["street", "County Road 8 after closing"],
  ["counter", "Scanning groceries and answering a customer at Pine Ridge Market"],
  ["shop", "The view across the grocery aisles"],
  ["alarm", "Checking the cooler alarm"],
  ["porch", "The neighborhood from the front porch"],
  ["phone", "Calling for help from home"],
  ["smile", "The smiling customer at the register"],
  ["monitor", "Camera 04 · His spider-legged form on the security monitor"],
];
function gallery(g) {
  const shots = g.shots.length
    ? g.shots.map((url, i) => [url, `Game screenshot ${i + 1}`])
    : g.id == 1
      ? defaultScreenshots.map(([name, caption]) => [
          `/screenshots/${["counter", "shop", "smile"].includes(name) ? "0.1.7" : "0.1.6"}/${name}.png`,
          caption,
        ])
      : [];
  if (!shots.length) return "";
  return `<section class="gallery" aria-label="Game screenshots"><h2>Gallery</h2><p class="gallery-note">In-game screenshots from an unfinished build. Select a thumbnail to explore.</p><button class="gallery-main" data-enlarge aria-label="Enlarge screenshot"><img src="${esc(shots[0][0])}" alt="${esc(shots[0][1])}"></button><p class="gallery-caption" aria-live="polite">${esc(shots[0][1])}</p><div class="gallery-thumbnails">${shots.map(([url, caption], i) => `<button data-shot="${esc(url)}" data-caption="${esc(caption)}" aria-label="View ${esc(caption)}" aria-pressed="${i === 0}"><img src="${esc(url)}" alt="" loading="lazy"></button>`).join("")}</div></section>`;
}
function modal(html) {
  dialog.innerHTML =
    '<button class="close" aria-label="Close">×</button>' + html;
  dialog.showModal();
}
document.onclick = async (e) => {
  let b = e.target.closest("button");
  if (!b) return;
  let d = b.dataset;
  if (b.closest(".account-popover")) b.closest("details").open = false;
  try {
    if (d.shot) {
      const gallery = b.closest(".gallery");
      const image = gallery.querySelector(".gallery-main img");
      image.src = d.shot;
      image.alt = d.caption;
      gallery.querySelector(".gallery-caption").textContent = d.caption;
      gallery
        .querySelectorAll("[data-shot]")
        .forEach((thumb) =>
          thumb.setAttribute("aria-pressed", String(thumb === b)),
        );
    }
    if ("enlarge" in d) {
      const image = b.querySelector("img");
      modal(
        `<figure class="gallery-expanded"><img src="${esc(image.src)}" alt="${esc(image.alt)}"><figcaption>${esc(image.alt)}</figcaption></figure>`,
      );
    }
    if ("switchAccount" in d || "savedAccount" in d) {
      const selected =
        "savedAccount" in d ? recentAccounts()[Number(d.savedAccount)] : null;
      await post("/auth", { action: "logout" });
      await render();
      if (selected?.provider === "google") {
        location.href = "/auth/google";
        return;
      }
      modal(login("login"));
      if (selected) dialog.querySelector("[name=name]").value = selected.email;
      return;
    }
    if (b.classList.contains("close")) dialog.close();
    if (d.login && d.login !== "logout" && page === "connect")
      sessionStorage.setItem("linkGame", "1");
    if (d.login === "logout") {
      await post("/auth", { action: "logout" });
      if (page !== "connect") location.hash = "";
      await render();
    } else if (d.login) modal(login(d.login));
    if (d.video)
      modal(
        `<video controls autoplay src="${esc(games.find((g) => g.id == d.video).trailer)}"></video>`,
      );
    if (d.build) {
      let notes;
      if (d.action === "notes") {
        notes = prompt(
          "Patch notes",
          games.flatMap((g) => g.builds).find((b) => b.id == d.build).notes,
        );
        if (notes === null) return;
      }
      if (
        d.action === "delete" &&
        !confirm("Permanently delete this hidden build and release?")
      )
        return;
      await post("/manage/build/" + d.build, { action: d.action, notes });
      await render();
    }
  } catch (err) {
    alert(err.message);
  }
};
document.onsubmit = async (e) => {
  e.preventDefault();
  let f = e.target,
    a = f.dataset.task,
    data = new FormData(f),
    v = Object.fromEntries(data),
    btn = f.querySelector("button"),
    title = btn.textContent;
  btn.disabled = true;
  btn.textContent = a === "upload" ? "Uploading…" : "Please wait…";
  try {
    if (a === "account-profile" || a === "account-security") {
      if (a === "account-security" && v.newPassword !== v.confirmPassword)
        throw Error("The new passwords do not match.");
      await post(
        a === "account-profile" ? "/account/profile" : "/account/security",
        v,
      );
      if (a === "account-security") {
        try {
          localStorage.setItem(
            "ashbrook.accounts",
            JSON.stringify(
              recentAccounts().filter(
                (item) =>
                  item.email !== account.email ||
                  item.provider !== account.provider,
              ),
            ),
          );
        } catch {}
      }
      await render();
      const feedback = document.querySelector(
        'form[data-task="' + a + '"] .form-feedback',
      );
      feedback.textContent =
        a === "account-profile" ? "Profile saved." : "Sign-in details updated.";
      return;
    }
    if (a === "connect") {
      await post("/connect", { code: v.code.trim().toUpperCase() });
      location.hash = "linked";
      return;
    }
    if (a === "game") {
      location.hash = "admin/" + (await post("/manage/game", v));
    } else if (a === "upload")
      await post("/manage/upload/" + (id || games[0].id), data);
    else await post("/auth", { action: a, ...v });
    await render();
  } catch (err) {
    const feedback = f.querySelector(".form-feedback");
    if (feedback) feedback.textContent = err.message;
    else alert(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = title;
  }
};
window.onhashchange = () => {
  scrollTo(0, 0);
  render();
};
render();
document.addEventListener("click", (event) => {
  const menu = document.querySelector(".account-menu");
  if (menu && !menu.contains(event.target)) menu.open = false;
});
document.addEventListener("keydown", (event) => {
  const menu = document.querySelector(".account-menu");
  if (event.key === "Escape" && menu?.open) {
    menu.open = false;
    menu.querySelector("summary").focus();
  }
});
