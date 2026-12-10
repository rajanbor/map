// Progressive enhancement. Searching, filtering, and reading work without this file.

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** Texts in the language of the page. English needs no table. */
const texts = JSON.parse(document.body.dataset.texts ?? "{}");
const t = (text) => texts[text] ?? text;
const prefix = document.documentElement.lang === "en" ? "" : `/${document.documentElement.lang}`;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// --- theme ------------------------------------------------------------------------

$("[data-theme-toggle]")?.addEventListener("click", () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  try {
    localStorage.setItem("theme", root.dataset.theme);
  } catch {
    // The choice then lasts for this page only.
  }
});

// --- small-screen menu --------------------------------------------------------------

const menu = $("#menu");
const menuButton = $("[data-menu]");
const toggleMenu = (open) => {
  menu.classList.toggle("open", open);
  menuButton.setAttribute("aria-expanded", String(open));
};
menuButton?.addEventListener("click", () => toggleMenu(!menu.classList.contains("open")));

// --- copy -------------------------------------------------------------------------

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-copy]");
  if (!button || button.classList.contains("done")) return;
  const label = button.getAttribute("aria-label");
  try {
    await navigator.clipboard.writeText(button.dataset.copy);
    button.setAttribute("aria-label", t("Copied"));
    button.dataset.done = t("Copied");
    button.classList.add("done");
  } catch {
    const command = button.closest(".command")?.querySelector("code");
    if (command) getSelection().selectAllChildren(command);
    button.setAttribute("aria-label", t("Could not copy"));
  }
  setTimeout(() => {
    button.setAttribute("aria-label", label);
    button.classList.remove("done");
  }, 1600);
});

// --- votes ------------------------------------------------------------------------

/** Votes of the signed-in visitor, when the page itself cannot contain them. */
const own = new Map();
const buttonsOf = (ref) => $$(`[data-vote="${CSS.escape(ref)}"]`);
const showVote = (ref, voted, votes) => {
  for (const button of buttonsOf(ref)) {
    button.setAttribute("aria-pressed", String(voted));
    $("[data-count]", button).textContent = votes;
  }
};
const showOwnVotes = () => own.forEach(({ voted, votes }, ref) => showVote(ref, voted, votes));

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** The heart shrinks to a dot, changes its color there, and springs back while the number rolls. */
const beat = async (button, ref, voted, votes) => {
  if (calm.matches) return showVote(ref, voted, votes);
  const count = $("[data-count]", button);
  const before = count.textContent;
  button.classList.add("beat");
  await wait(220);
  showVote(ref, voted, votes);
  count.dataset.before = before;
  count.classList.add(voted ? "roll-up" : "roll-down");
  await wait(380);
  count.classList.remove("roll-up", "roll-down");
  button.classList.remove("beat");
};

/** A short message under a vote button, also for screen readers. */
const tell = (button, text) => {
  button.dataset.note = text;
  $("[data-status]").textContent = text;
  clearTimeout(button.noteTimer);
  button.noteTimer = setTimeout(() => {
    delete button.dataset.note;
    $("[data-status]").textContent = "";
  }, 4000);
};

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-vote-note]");
  if (button) tell(button, button.dataset.voteNote);
});

const saving = new Set();
// Listening on the document also covers results that are loaded later.
document.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-vote]");
  const ref = button?.dataset.vote;
  if (!button || saving.has(ref)) return;
  saving.add(ref);
  const before = { voted: button.getAttribute("aria-pressed") === "true", votes: Number($("[data-count]", button).textContent) };
  const voted = !before.voted;
  // The result is shown at once, and taken back if it cannot be saved.
  const shown = beat(button, ref, voted, Math.max(0, before.votes + (voted ? 1 : -1)));
  let state = before;
  try {
    const response = await fetch(`/v1/resources/${ref}/votes`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ voted }) });
    if (response.status === 401) return void location.assign(`${prefix}/sign-in?return=${encodeURIComponent(location.pathname + location.search)}`);
    const body = await response.json();
    if (response.ok) own.set(ref, (state = body.data));
    else tell(button, t("Could not save the vote. Try again."));
  } catch {
    tell(button, t("Could not save the vote. Try again."));
  } finally {
    await shown;
    showVote(ref, state.voted, state.votes);
    saving.delete(ref);
  }
});

// --- session ------------------------------------------------------------------------

// Pages are cached for everyone, so a signed-in visitor is recognized here.
const signedIn = $("[data-signed-in]");
const recognize = async () => {
  try {
    const response = await fetch("/v1/session");
    const { data } = await response.json();
    if (data?.signedIn) {
      $("[data-login]").textContent = data.login;
      signedIn.hidden = false;
      $("[data-signed-out]").hidden = true;
      for (const { ref, votes } of data.votes ?? []) own.set(ref, { voted: true, votes });
      showOwnVotes();
    }
  } catch {
    // The page still works as for a signed-out visitor.
  }
};
if (signedIn && /(?:^|; )map_signed_in=1/.test(document.cookie)) void recognize();

// --- documentation menu -------------------------------------------------------------

const tree = $("[data-tree]");
const mark = document.createElement("span");
/** Draws the line to the current page, and the mark beside its section. */
const trace = () => {
  for (const line of $$(".trace", tree)) {
    const row = $("a[aria-current]", line.parentElement)?.parentElement;
    line.style.height = row ? `${row.offsetTop + row.offsetHeight / 2}px` : "0";
    line.classList.toggle("on", Boolean(row));
  }
  const head = $("a[aria-current]", tree)?.closest(".branch.open")?.querySelector("h2");
  mark.classList.toggle("on", Boolean(head));
  if (head) mark.style.top = `${head.offsetTop + (head.offsetHeight - 16) / 2}px`;
};
const toggleBranch = (branch, open) => {
  branch.classList.toggle("open", open);
  $("button", branch).setAttribute("aria-expanded", String(open));
};
if (tree) {
  mark.className = "mark";
  tree.append(mark);
  for (const list of $$("ul", tree)) {
    const line = document.createElement("li");
    line.className = "trace";
    line.setAttribute("aria-hidden", "true");
    list.append(line);
  }
  tree.addEventListener("click", (event) => {
    const branch = event.target.closest("h2 button")?.closest(".branch");
    if (branch) toggleBranch(branch, !branch.classList.contains("open"));
  });
  // Sections move while another one folds, and the mark follows.
  new ResizeObserver(trace).observe(tree);
  requestAnimationFrame(() => requestAnimationFrame(trace));
}

// --- filter menus ---------------------------------------------------------------------

const closeMenus = (except) => $$("details.menu[open]").forEach((item) => item !== except && (item.open = false));
document.addEventListener("click", (event) => closeMenus(event.target.closest("details.menu")));
document.addEventListener("keydown", (event) => {
  const open = event.target.closest?.("details.menu");
  if (!open) return;
  if (event.key === "Escape" && open.open) {
    open.open = false;
    $("summary", open).focus();
  }
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  open.open = true;
  const links = $$("a", open);
  const at = links.indexOf(document.activeElement);
  const step = event.key === "ArrowDown" ? 1 : -1;
  links[at < 0 ? Math.max(0, links.findIndex((link) => link.hasAttribute("aria-current"))) : (at + step + links.length) % links.length].focus();
});

// --- moving between pages without a page load -----------------------------------------

// Lists and documentation pages only replace their content and the selected menu entry, so
// the page does not jump. Every link also works as a normal request, which is used when
// anything goes wrong.
const kindOf = (url) => {
  if (url.origin !== location.origin || !`${url.pathname}/`.startsWith(`${prefix}/`)) return undefined;
  const path = url.pathname.slice(prefix.length) || "/";
  if (path === "/" || path === "/explore") return "browse";
  return path === "/docs" || path.startsWith("/docs/") ? "docs" : undefined;
};
const kind = $("[data-swap]")?.dataset.swap;
const pageOf = (url) => url.pathname + url.search;
let shownPage = pageOf(location);
let loading;
// On large screens the panel scrolls, on small screens the page does.
const scroller = () => (getComputedStyle($("#main")).overflowY === "auto" ? $("#main") : document.documentElement);

const visit = async (url, push, position = 0) => {
  loading?.abort();
  const current = (loading = new AbortController());
  const content = $("[data-swap]");
  content.setAttribute("aria-busy", "true");
  try {
    const response = await fetch(url, { signal: current.signal, headers: { accept: "text/html" } });
    const next = new DOMParser().parseFromString(await response.text(), "text/html");
    const replacement = $(`[data-swap="${kind}"]`, next);
    if (!response.ok || !replacement) throw new Error("unexpected page");
    if (current.signal.aborted) return;
    const left = scroller().scrollTop;
    const focused = content.contains(document.activeElement);
    content.replaceWith(document.adoptNode(replacement));
    if (focused) $("#main").focus({ preventScroll: true });
    if (kind === "browse") $("h1").textContent = $("h1", next).textContent;
    document.title = next.title;
    $("[data-search] input").value = $("[data-search] input", next).value;
    const selected = new Set($$("[data-side] li a[aria-current]", next).map((link) => link.getAttribute("href")));
    for (const link of $$("[data-side] li a")) {
      if (selected.has(link.getAttribute("href"))) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    // Links that lead back to this page, such as the other language.
    const targets = $$("[data-sync]", next);
    $$("[data-sync]").forEach((link, index) => targets[index] && link.setAttribute("href", targets[index].getAttribute("href")));
    if (push) {
      history.replaceState({ position: left }, "");
      history.pushState(null, "", url);
    }
    shownPage = pageOf(url);
    scroller().scrollTop = position;
    if (url.hash) document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView();
    toggleMenu(false);
    showOwnVotes();
    if (tree) {
      const branch = $("a[aria-current]", tree)?.closest(".branch");
      if (branch) toggleBranch(branch, true);
      trace();
    }
  } catch {
    if (!current.signal.aborted) location.assign(url);
  }
};

if (kind) {
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[href]");
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const url = new URL(link.href);
    if (kindOf(url) !== kind || (url.hash && pageOf(url) === shownPage)) return;
    event.preventDefault();
    void visit(url, true);
  });
  document.addEventListener("submit", (event) => {
    if (kind !== "browse" || !event.target.matches("[data-browse-form]")) return;
    event.preventDefault();
    const url = new URL(event.target.action);
    for (const [name, value] of new FormData(event.target)) if (value !== "") url.searchParams.set(name, value);
    void visit(url, true);
  });
  addEventListener("popstate", (event) => {
    const url = new URL(location.href);
    if (pageOf(url) !== shownPage) void visit(url, false, event.state?.position);
  });
}

// --- search suggestions (WAI-ARIA combobox) ------------------------------------------

const form = $("[data-search]");
if (form) {
  const input = $("input", form);
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const shortcut = $("[data-shortcut]");
  shortcut.textContent = mac ? "⌘ K" : "Ctrl K";
  shortcut.hidden = false;
  document.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "k" || !(mac ? event.metaKey : event.ctrlKey) || event.shiftKey || event.altKey) return;
    event.preventDefault();
    input.focus();
    input.select();
  });
  const list = $("#suggestions");
  const status = $("[data-search-status]");
  let options = [];
  let active = -1;
  let timer;
  let request;

  const close = () => {
    clearTimeout(timer);
    request?.abort();
    list.hidden = true;
    active = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  };
  const open = () => {
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  };
  const select = (index) => {
    active = index;
    options.forEach((option, position) => option.setAttribute("aria-selected", String(position === active)));
    if (active < 0) return input.removeAttribute("aria-activedescendant");
    input.setAttribute("aria-activedescendant", options[active].id);
    options[active].scrollIntoView({ block: "nearest" });
  };
  // Content is added with textContent only, never as HTML.
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const message = (text) => {
    options = [];
    list.replaceChildren(element("p", text));
    open();
    status.textContent = text;
  };
  const show = (items, total, partial, query) => {
    const option = (href, ...children) => {
      const link = element("a");
      link.href = href;
      link.role = "option";
      link.tabIndex = -1;
      link.append(...children);
      return link;
    };
    options = items.map((item) => option(`${prefix}/r/${item.ref}`, element("span", item.name, "name"), element("span", item.type, "quiet"), element("span", item.description, "text")));
    options.push(option(`${prefix}/explore?q=${encodeURIComponent(query)}`, element("span", `${t("Show all results")} → `, "name"), element("span", String(total), "quiet")));
    options.forEach((node, index) => {
      node.id = `suggestion-${index}`;
      node.setAttribute("aria-selected", "false");
      node.addEventListener("mousemove", () => active !== index && select(index));
    });
    list.replaceChildren(...(partial ? [element("p", t("No exact match. Related:"))] : []), ...options);
    active = -1;
    input.removeAttribute("aria-activedescendant");
    open();
    status.textContent = `${t("Show all results")}: ${total}`;
  };
  const load = async () => {
    const query = input.value.trim();
    if (query === "") return close();
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    const slow = setTimeout(() => !signal.aborted && message(t("Searching…")), 250);
    try {
      const response = await fetch(`/v1/search?lang=${document.documentElement.lang}&limit=6&q=${encodeURIComponent(query)}`, { signal });
      const body = await response.json();
      if (signal.aborted) return;
      if (!response.ok) message(body.error.message);
      else if (body.data.length === 0) message(t("Nothing matches. Try a broader word."));
      else show(body.data, body.pagination.total, body.partial, query);
    } catch {
      if (!signal.aborted) message(t("Suggestions are unavailable. Press Enter to search."));
    } finally {
      clearTimeout(slow);
    }
  };

  input.addEventListener("input", () => {
    clearTimeout(timer);
    request?.abort();
    timer = setTimeout(load, 120);
  });
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      if (!list.hidden) event.preventDefault();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (list.hidden) return void load();
      if (options.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      // Position -1 is the text field itself.
      select(((active + 1 + step + options.length + 1) % (options.length + 1)) - 1);
    } else if (event.key === "Enter" && active >= 0) {
      event.preventDefault();
      options[active].click();
      close();
    } else if (event.key === "Enter") close();
  });
  input.addEventListener("focus", () => input.value.trim() !== "" && list.hidden && document.activeElement === input && input.dataset.touched && load());
  input.addEventListener("input", () => (input.dataset.touched = "1"), { once: true });
  document.addEventListener("pointerdown", (event) => !form.contains(event.target) && close());
  form.addEventListener("focusout", (event) => !form.contains(event.relatedTarget) && close());
  // Keep focus in the field while an option is clicked.
  list.addEventListener("click", close);
  list.addEventListener("mousedown", (event) => event.preventDefault());
}

// --- publish form -------------------------------------------------------------------

const publish = $("[data-publish]");
if (publish) {
  const errors = $("[data-errors]", publish);
  const value = (name) => publish.elements[name]?.value ?? "";
  const update = () => {
    for (const section of $$("[data-source]", publish)) section.hidden = section.dataset.source !== value("source");
    $("[data-author]", publish).hidden = value("attribution") !== "name";
  };
  publish.addEventListener("change", update);
  update();

  const fail = (message, details = []) => {
    const list = document.createElement("ul");
    list.append(...details.map((detail) => Object.assign(document.createElement("li"), { textContent: detail })));
    errors.replaceChildren(Object.assign(document.createElement("strong"), { textContent: message }), ...(details.length > 0 ? [list] : []));
    errors.hidden = false;
    errors.focus();
  };
  const encode = async (file) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      if (bytes.includes(0)) throw new Error("binary");
      return { path: file.name, encoding: "utf8", content: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) };
    } catch {
      let text = "";
      for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
      return { path: file.name, encoding: "base64", content: btoa(text) };
    }
  };

  publish.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $("button.primary", publish);
    const payload = {
      type: value("type"),
      attribution: { mode: value("attribution"), ...(value("attribution") === "name" ? { name: value("author") } : {}) },
      rightsConfirmed: publish.elements.rights.checked,
      website: value("website"),
    };
    errors.hidden = true;
    button.disabled = true;
    try {
      if (value("source") === "repository") {
        if (value("repository") === "") return fail("Enter a repository URL");
        payload.repository = value("repository");
      } else if (value("source") === "upload") {
        const files = [...publish.elements.files.files];
        if (files.length === 0 || value("uploadId") === "") return fail("Choose files and enter an id");
        if (files.length > 100 || files.reduce((sum, file) => sum + file.size, 0) > 512 * 1024) return fail("Upload at most 100 files and 512 KB");
        payload.id = value("uploadId");
        payload.files = await Promise.all(files.map(encode));
      } else for (const name of ["name", "category", "description", "content", "license", "version", "tags", "id"]) payload[name] = value(name);

      const response = await fetch("/v1/submissions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const body = await response.json();
      if (!response.ok) return fail(body.error.message, body.error.details);
      location.assign(`${new URL(body.data.statusUrl).pathname}?new`);
    } catch {
      fail("The submission could not be sent. Check your connection and try again.");
    } finally {
      button.disabled = false;
    }
  });
}
