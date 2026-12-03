/* Settings → Configure Beszel hub. Step 2 picks or creates a read-only user,
 * step 3 picks systems, and the last press does both in one request
 * (/api/admin/beszel/apply). Superuser credentials are sent per request only. */
import { $, esc, api } from "./console.js";

const modal = $("#onboard-modal");
let SYSTEMS = [];
let USERS = [];
let HUB = "";
let ENV_IDENTITY = "";
let ENV_MATCH_ID = null;
let MISMATCH_NOTE = "";
let READER = null; // { id, email, isNew }
const picked = new Set();

const stepEl = (n) => document.querySelector(`[data-wiz="${n}"]`);

function show(n) {
  for (const el of document.querySelectorAll(".wiz-step")) el.hidden = el.dataset.wiz !== String(n);
  for (const el of document.querySelectorAll("[data-wiz-dot]")) {
    el.classList.toggle("on", Number(el.dataset.wizDot) === n);
    el.classList.toggle("done", Number(el.dataset.wizDot) < n);
  }
  stepEl(n)?.scrollTo?.({ top: 0 });
  stepEl(n)?.querySelector("input, select, button")?.focus();
}

/** every open starts clean: last run's result bar, user, ticks and superuser
 *  password must not linger into the next one */
function reset() {
  clearAlert();
  SYSTEMS = [];
  USERS = [];
  HUB = "";
  ENV_IDENTITY = "";
  ENV_MATCH_ID = null;
  MISMATCH_NOTE = "";
  READER = null;
  picked.clear();

  for (const id of ["wiz-identity", "wiz-password", "wiz-email", "wiz-reader-password", "wiz-search"]) $(`#${id}`).value = "";
  $("#wiz-user").innerHTML = "";
  $("#wiz-list").innerHTML = "";
  $("#wiz-count").textContent = "";
  $("#wiz-env").textContent = "";
  $("#wiz-reload").textContent = "";
  $("#wiz-user-note").hidden = true;
  $("#wiz-new-user").hidden = false;
  $("#wiz-next-3").disabled = false;
  $("#wiz-next-3").textContent = "create & share";
  for (const n of [1, 2, 3]) err(n, "");
}

function open() {
  reset();
  modal.hidden = false;
  requestAnimationFrame(() => modal.classList.add("open"));
  show(1);
}

function close() {
  modal.classList.remove("open");
  setTimeout(() => (modal.hidden = true), 150);
}

const err = (n, msg, hint) => {
  const box = $(`#wiz-err-${n}`);
  box.innerHTML = msg ? `${esc(msg)}${hint ? `<span class="wiz-hint">${esc(hint)}</span>` : ""}` : "";
};

const creds = () => ({
  identity: $("#wiz-identity").value.trim(),
  password: $("#wiz-password").value,
});

/* --------------------------------------------------------------- generators */
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
// rejection sampling: `byte % length` leans on the front of the alphabet whenever 256 does not
// divide by it evenly, so bytes past the last whole multiple are drawn again instead
const rand = (n, alphabet = ALPHA) => {
  const limit = 256 - (256 % alphabet.length);
  let out = "";
  while (out.length < n) {
    for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) {
      if (out.length < n && b < limit) out += alphabet[b % alphabet.length];
    }
  }
  return out;
};
const LOWER = "abcdefghijkmnopqrstuvwxyz23456789";

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** bsp-readonly-<4 chars>@<the hub's own domain>
 *
 * Domain comes from the hub URL, not the superuser's address. localhost and
 * bare IPs have no usable domain (the hub rejects "x@localhost"), so those fall
 * back to beszel.local. It is a plain text field; the operator can retype it.
 */
function suggestEmail() {
  const host = hostOf(HUB);
  const usable = host && host.includes(".") && host !== "localhost" && !/^[\d.]+$/.test(host);
  return `bsp-readonly-${rand(4, LOWER)}@${usable ? host : "beszel.local"}`;
}

const generatePassword = () => rand(32);

/* ------------------------------------------------------------- user select */
const roleLabel = (role) => (role === "readonly" ? "Read-only" : role === "admin" ? "Admin" : "User");

function buildUserSelect() {
  const envMatch = USERS.find((u) => u.email?.toLowerCase() === ENV_IDENTITY);

  const options = USERS.map((u) => {
    const inEnv = u.email?.toLowerCase() === ENV_IDENTITY;
    const label = `${u.email} (${roleLabel(u.role)})${inEnv ? " - currently in .env" : ""}`;
    return `<option value="${esc(u.id)}">${esc(label)}</option>`;
  });
  options.push('<option value="__new">+ create a new user</option>');
  $("#wiz-user").innerHTML = options.join("");

  ENV_MATCH_ID = envMatch ? envMatch.id : null;
  MISMATCH_NOTE = ENV_IDENTITY && !envMatch ? `.env points at ${ENV_IDENTITY} — not on the beszel hub yet` : "";

  $("#wiz-user").value = envMatch ? envMatch.id : "__new";
  if (!envMatch) freshNewUser();
  syncNewUser();
}

/** a new address and password every time "create a new user" is picked */
function freshNewUser() {
  $("#wiz-email").value = ENV_IDENTITY && !USERS.some((u) => u.email?.toLowerCase() === ENV_IDENTITY)
    ? ENV_IDENTITY
    : suggestEmail();
  $("#wiz-reader-password").value = generatePassword();
}

function syncNewUser() {
  const value = $("#wiz-user").value;
  const isNew = value === "__new";
  const note = $("#wiz-user-note");
  $("#wiz-new-user").hidden = !isNew;
  $("#wiz-next-3").textContent = isNew ? "create & share" : "share";

  if (isNew) {
    note.textContent = MISMATCH_NOTE;
    note.hidden = !MISMATCH_NOTE;
  } else if (value === ENV_MATCH_ID) {
    note.hidden = true; // the option already says "currently in .env"
  } else {
    note.textContent = "keeps its current password";
    note.hidden = false;
  }
}

$("#wiz-user").addEventListener("change", () => {
  if ($("#wiz-user").value === "__new") freshNewUser();
  syncNewUser();
});

/* ------------------------------------------------------------------ alerts */
function alertBox(html, kind = "") {
  const box = $("#wiz-alert");
  box.className = `wiz-alert ${kind}`.trim();
  box.innerHTML = html;
  box.hidden = false;
}

const clearAlert = () => ($("#wiz-alert").hidden = true);

/* ---------------------------------------------------------------- step 1 */
$("#wiz-next-1").addEventListener("click", async () => {
  const { identity, password } = creds();
  if (!identity || !password) return err(1, "both fields are needed");

  const btn = $("#wiz-next-1");
  btn.disabled = true;
  err(1, "");

  // api() throws when the session is gone (it shows the login screen itself) —
  // without this the button stays dead and the modal floats over the login form
  let res;
  try {
    res = await api("/api/admin/beszel/inspect", { method: "POST", body: JSON.stringify(creds()) });
  } catch {
    close();
    return;
  } finally {
    btn.disabled = false;
  }

  if (res.error) return err(1, res.error, res.hint);

  SYSTEMS = res.systems || [];
  USERS = res.users || [];
  HUB = res.hub || "";
  ENV_IDENTITY = res.envIdentity || "";
  clearAlert();
  buildUserSelect();
  show(2);
});

/* ---------------------------------------------------------------- step 2 */
$("#wiz-back-2").addEventListener("click", () => show(1));

$("#wiz-gen").addEventListener("click", () => {
  $("#wiz-reader-password").value = generatePassword();
});

$("#wiz-next-2").addEventListener("click", () => {
  const selected = $("#wiz-user").value;
  const isNew = selected === "__new";
  const email = (isNew ? $("#wiz-email").value : USERS.find((u) => u.id === selected)?.email || "").trim();
  const password = $("#wiz-reader-password").value;

  if (!email) return err(2, "pick a user or create one");
  if (isNew && !email.includes("@")) return err(2, "that is not an email address");
  if (isNew && password.length < 8) return err(2, "password needs 8+ characters — press generate");

  err(2, "");
  READER = { id: isNew ? null : selected, email, isNew };

  // pre-tick what this user can already see
  picked.clear();
  if (!isNew) for (const sys of SYSTEMS) if ((sys.users || []).includes(selected)) picked.add(sys.id);

  $("#wiz-search").value = "";
  renderSystems();
  show(3);
});

/* ---------------------------------------------------------------- step 3 */
function renderSystems() {
  const q = $("#wiz-search").value.trim().toLowerCase();
  const rows = SYSTEMS.filter((s) => !q || s.name.toLowerCase().includes(q));

  $("#wiz-list").innerHTML = rows.length
    ? rows
        .map(
          (s) => `<label class="wiz-sys">
            <input type="checkbox" data-sys="${esc(s.id)}" ${picked.has(s.id) ? "checked" : ""} />
            <span class="wiz-sys-name">${esc(s.name)}</span>
            <span class="wiz-sys-meta">${(s.users || []).length} user${(s.users || []).length === 1 ? "" : "s"}</span>
          </label>`,
        )
        .join("")
    : `<p class="small dim wiz-empty">${SYSTEMS.length ? "no system matches that search" : "this beszel hub has no systems yet"}</p>`;

  // who + how many, in one muted line instead of crowding the header
  $("#wiz-count").innerHTML = `<b>${esc(READER?.email || "")}</b> · ${picked.size} of ${SYSTEMS.length} selected${
    q ? ` · showing ${rows.length}` : ""
  }`;
  $("#wiz-next-3").disabled = picked.size === 0;
}

$("#wiz-list").addEventListener("change", (e) => {
  const box = e.target.closest("[data-sys]");
  if (!box) return;
  if (box.checked) picked.add(box.dataset.sys);
  else picked.delete(box.dataset.sys);
  renderSystems();
});

$("#wiz-search").addEventListener("input", renderSystems);

$("#wiz-toggle-all").addEventListener("click", () => {
  const q = $("#wiz-search").value.trim().toLowerCase();
  const visible = SYSTEMS.filter((s) => !q || s.name.toLowerCase().includes(q)).map((s) => s.id);
  const allOn = visible.every((id) => picked.has(id));
  for (const id of visible) {
    if (allOn) picked.delete(id);
    else picked.add(id);
  }
  renderSystems();
});

$("#wiz-back-3").addEventListener("click", () => {
  clearAlert();
  show(2);
});

/* one request does both: create the user (if new) and share the systems */
$("#wiz-next-3").addEventListener("click", async () => {
  const btn = $("#wiz-next-3");
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = "working…";
  err(3, "");
  alertBox(`<span class="wiz-dots"></span> ${READER.isNew ? "creating" : "sharing"} ${esc(READER.email)}…`, "loading");

  let res;
  try {
    res = await api("/api/admin/beszel/apply", {
      method: "POST",
      body: JSON.stringify({
        ...creds(),
        userId: READER.isNew ? undefined : READER.id,
        email: READER.isNew ? READER.email : undefined,
        readerPassword: READER.isNew ? $("#wiz-reader-password").value : undefined,
        systemIds: [...picked],
      }),
    });
  } catch {
    btn.disabled = false;
    btn.textContent = label;
    clearAlert();
    close();
    return;
  }

  btn.disabled = false;
  btn.textContent = label;

  if (res.error) {
    clearAlert();
    return err(3, res.error, res.hint);
  }

  alertBox(
    `<span class="wiz-tick">✓</span> ${res.created ? "created" : "updated"} <b>${esc(res.email)}</b> · ${res.assigned} of ${
      res.total
    } systems`,
    "success",
  );

  // three different cases, and the .env advice differs for each:
  //   created            → we generated the password, both lines are new
  //   existing + in .env → nothing to do at all
  //   existing, not in .env → .env needs the lines, with *its* existing password
  const inEnv = !res.created && res.email.toLowerCase() === ENV_IDENTITY;

  // when the password was not made here, the line holds a placeholder; the note below says which password goes there
  const password = res.created ? $("#wiz-reader-password").value : "change-me-readonly-password";
  $("#wiz-env").textContent = `BESZEL_IDENTITY=${res.email}\nBESZEL_PASSWORD=${password}`;

  $("#wiz-reload").innerHTML = res.created
    ? "paste into <code>.env</code>, then restart"
    : inEnv
      ? "already in <code>.env</code> — nothing to paste, just reload"
      : "this user was already on the beszel hub, so use its existing password — add both lines to <code>.env</code>, then restart";

  show(4);
});

/* ---------------------------------------------------------------- step 4 */
$("#wiz-copy").addEventListener("click", async () => {
  const text = $("#wiz-env").textContent;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.cssText = "position:fixed;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  $("#wiz-copy").textContent = "copied";
  setTimeout(() => ($("#wiz-copy").textContent = "copy"), 1200);
});

$("#wiz-finish").addEventListener("click", close);

/* ---------------------------------------------------------------- chrome */
$("#onboard-open").addEventListener("click", open);
$("#wiz-close").addEventListener("click", close);
modal.addEventListener("click", (e) => {
  if (e.target === modal) close();
});
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !modal.hidden) close();
});
