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
let games, user, google, checkout, admin, page, id;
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
const price = (g) =>
  g.owned ? "Owned" : g.price ? "$" + (g.price / 100).toFixed(2) : "Free";
const art = (g) => (g.cover ? `<img src="${esc(g.cover)}" alt="">` : "");
const latest = (g) => g.builds.find((b) => b.id === g.latest);
function cta(g, b = latest(g)) {
  if (b?.external)
    return `<a class="btn primary" href="${esc(b.url)}" download>${icon("download")} Download v${esc(b.version)}</a>`;
  if (!b && g.downloadUrl)
    return `<a class="btn primary" href="${esc(g.downloadUrl)}" download>${icon("download")} Download setup.exe</a>`;
  if (!b && g.price)
    return `<span class="tag">Launch price · ${price(g)}</span>`;
  if (!b) return '<span class="tag">First build pending</span>';
  if (!g.price || g.owned)
    return `<a class="btn primary" href="/download/${b.id}">${icon("download")} Download v${esc(b.version)}</a>`;
  if (!checkout) return `<span class="tag">Sales paused · ${price(g)}</span>`;
  return `<button class="primary" data-buy="${g.id}">Buy ${price(g)} · Test mode</button>`;
}
function card(g) {
  return `<a class="entry" href="#game/${g.id}"><div>${art(g)}<div><h3>${esc(g.title)}</h3><small>${esc(g.genre)}</small></div></div><span>${icon("windows")} Windows</span><span>${esc(g.stage)} ${latest(g) ? "· v" + esc(latest(g).version) : ""}</span><em>${price(g)}</em><span class="go">›</span></a>`;
}
function catalog() {
  return `<div class="intro"><h1>Game library</h1><label class="search"><svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg><input type="search" placeholder="Search games" aria-label="Search games"></label></div><div class="tools"><div class="switch">${["All games", "Free", "Paid"].map((v, i) => `<button data-filter="${i}" aria-pressed="${i === 0}">${v}</button>`).join("")}</div><small id="total"></small></div><section class="list"><div class="head"><span>Game</span><span>Platform</span><span>Release</span><span>Price</span></div><div id="results"></div></section>`;
}
function filter() {
  let s = $(".search input").value.toLowerCase(),
    i = $("[aria-pressed=true]").dataset.filter;
  let rows = games.filter(
    (g) =>
      (g.title + " " + g.genre).toLowerCase().includes(s) &&
      (i === "0" || (i === "1" ? g.price === 0 : g.price > 0)),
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
document.addEventListener("click", (e) => {
  if (e.target.dataset.filter) {
    $("[aria-pressed=true]").setAttribute("aria-pressed", "false");
    e.target.setAttribute("aria-pressed", "true");
    filter();
  }
});

function release(g, b, manage = false) {
  return `<article><div class="row"><h3>${esc(g.title)} · v${esc(b.version)}</h3>${b.id === g.latest ? "<strong>Latest</strong>" : b.hidden ? "Hidden" : ""}</div><small>${new Date(b.date).toLocaleString()} · ${(b.size / 1048576).toFixed(2)} MB · Windows ${b.installer ? "installer (.exe)" : "ZIP"}</small><p>${esc(b.notes)}</p>${manage ? `<div class="actions">${["notes", ...(b.hidden ? ["restore", "delete"] : b.id === g.latest ? [] : ["latest", "hide"])].map((a) => `<button data-build="${b.id}" data-action="${a}">${a === "latest" ? "Make latest" : a === "notes" ? "Edit notes" : a}</button>`).join("")}</div>` : cta(g, b)}</article>`;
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
function login(action) {
  const admin = action === "admin",
    register = action === "register",
    title = admin ? "Studio admin" : register ? "Create account" : "Sign in";
  return `<form data-task="${action}"><h2>${title}</h2>${admin ? "" : `${google ? '<a class="btn google" href="/auth/google">Continue with Google</a>' : '<button type="button" disabled>Google sign-in · Coming soon</button>'}<small class="or">or use your email</small><label>Email address<input required name="name" type="email" autocomplete="email" placeholder="you@example.com"></label>`}<label>${admin ? "Private admin key" : "Ashbrook password"}<input required type="password" name="password" minlength="12" maxlength="256" autocomplete="${register ? "new-password" : "current-password"}"></label>${register ? "<small>Choose a new password with at least 12 characters. Never use your email password.</small>" : ""}<button class="primary">${admin ? "Sign in" : title}</button>${admin ? "" : `<button type="button" data-login="${register ? "login" : "register"}">${register ? "Sign in instead" : "Create account"}</button><small>Use the same sign-in method each time to access your library.</small>`}</form>`;
}

function dashboard(g) {
  const field = (k, label, multi = false) =>
    `<label>${label}${multi ? `<textarea name="${k}">${esc(k === "shots" ? g?.shots.join("\n") : g?.[k])}</textarea>` : `<input name="${k}" value="${esc(g?.[k])}">`}</label>`;
  return `<h2>Studio dashboard</h2><div class="actions">${games.map((x) => `<a class="btn ${g === x ? "primary" : ""}" href="#admin/${x.id}">${esc(x.title)}</a>`).join("")}<a href="#admin/new" class="btn">+ Add game</a></div><div class="grid"><form data-task="game"><h3>Game details</h3><input type="hidden" name="id" value="${g?.id || ""}">${field("title", "Title")}${field("genre", "Genre")}${field("stage", "Development stage")}<label>Price in USD · 0 for free<input type="number" step=".01" min="0" required name="price" value="${(g?.price || 0) / 100}"></label>${field("description", "Description", true)}${field("requirements", "System requirements", true)}${field("downloadUrl", "Setup download URL · public GitHub release asset")}${field("cover", "Cover image URL")}${field("shots", "Screenshots · one HTTPS URL per line", true)}${field("trailer", "Trailer · direct HTTPS MP4 URL")}<button class="primary">Save game</button></form><div>${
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
  ({ games, user, google, checkout } = await (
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
              notes: item.notes || "",
              url: item.url,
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
  [page, id] = location.hash.slice(1).split("/");
  let g = games.find((x) => x.id == id) || games[0];
  $("header").innerHTML =
    `<div class="wrap row"><a class="logo" href="#">Ashbrook <span>Studios</span></a><nav>${[
      ["", "Games"],
      ["updates", "Updates"],
      ["library", "My library"],
    ]
      .map(
        ([k, v]) =>
          `<a class="${k === page || (!k && ["game", "history"].includes(page)) ? "active" : ""}" href="#${k}">${k === "library" ? icon("library") : ""}${v}</a>`,
      )
      .join(
        "",
      )}</nav><button data-login="${user ? "logout" : "login"}">${icon("user")}${user ? "Sign out" : "Sign in"}</button></div>`;
  if (page === "connect") sessionStorage.setItem("linkGame", "1");
  if (page === "library" && user && sessionStorage.getItem("linkGame")) {
    location.hash = "connect";
    return;
  }
  if (page !== "connect") sessionStorage.removeItem("linkGame");
  let body = "";
  if (page === "connect")
    body = admin
      ? "Sign out of admin and sign in with your player account."
      : !user
        ? login("login")
        : `<form data-task="connect"><h2>Link Still Open</h2><p>Signed in as ${esc(user)}. Enter the code displayed by your game. Only link a game running on your own PC.</p><label>Game code<input required name="code" autocomplete="off" maxlength="10" minlength="10"></label><button class="primary">Play with this account</button></form>`;
  else if (page === "linked")
    body = "<h2>Game connected</h2><p>Return to Still Open to play.</p>";
  else if (page === "admin")
    body = admin
      ? dashboard(id === "new" ? null : g) +
        `<form data-task="tester"><h3>Still Open · Alpha access</h3><label>Registered player email<input name="name" type="email" required></label><label><input type="checkbox" name="remove"> Revoke alpha access</label><button>Update access</button></form>`
      : login("admin");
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
          : (id === "paid"
              ? "<p>Waiting for Stripe confirmation? <button data-refresh>Refresh library</button></p>"
              : "") +
            (games
              .filter((x) => x.owned)
              .map(card)
              .join("") || "Your purchased games will appear here."));
  else if (page === "updates") body = "<h2>All updates</h2>" + feed(games);
  else if (page === "history")
    body = `<a href="#game/${g.id}">← ${esc(g.title)}</a><h2>Version history</h2>${feed([g])}`;
  else if (page === "game")
    body = `<a class="back" href="#">‹ Game library</a><div class="intro"><h1>${esc(g.title)}</h1><div class="actions">${g.trailer ? `<button data-video="${g.id}">Watch trailer</button>` : ""}${cta(g)}</div></div><div class="meta">${esc(g.genre)} · ${esc(g.stage)} · Windows · ${price(g)}</div><div class="grid"><div>${g.cover ? `<div class="shot">${art(g)}</div>` : ""}<h2>About the game</h2><p>${esc(g.description)}</p><h3>System requirements</h3><p>${esc(g.requirements)}</p>${g.shots.map((s) => `<img class="shot" src="${esc(s)}" alt="Game screenshot">`).join("")}</div><div><h2>Version history</h2>${feed([g])}</div></div>`;
  else body = catalog();
  $("main").innerHTML = '<div class="wrap inner">' + body + "</div>";
  if ($("#results")) filter();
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
  try {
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
    if (d.buy) {
      if (!user) return modal(login("login"));
      if (admin || !checkout)
        return modal(
          "<p>" +
            (admin
              ? "Use a player account for checkout."
              : "Stripe test checkout has not been configured yet.") +
            "</p>",
        );
      location.href = await post("/buy/" + d.buy, {});
    }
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
    if ("refresh" in d) await render();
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
    if (a === "connect") {
      await post("/connect", { code: v.code.trim().toUpperCase() });
      location.hash = "linked";
      return;
    }
    if (a === "tester") {
      await post("/manage/tester", v);
      alert(v.remove ? "Alpha access removed" : "Alpha access granted");
      return;
    }
    if (a === "game") {
      v.price = Math.round(Number(v.price) * 100);
      location.hash = "admin/" + (await post("/manage/game", v));
    } else if (a === "upload")
      await post("/manage/upload/" + (id || games[0].id), data);
    else await post("/auth", { action: a, ...v });
    await render();
  } catch (err) {
    alert(err.message);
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
