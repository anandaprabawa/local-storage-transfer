const fromInput = document.getElementById("from");
const toInput = document.getElementById("to");
const transferButton = document.getElementById("transfer");
const statusElement = document.getElementById("status");

const state = { tabs: [], from: null, to: null, openPicker: null };
const pickers = {
  from: createPicker("from"),
  to: createPicker("to"),
};

init();

async function init() {
  const tabs = await chrome.tabs.query({});
  state.tabs = tabs.filter((tab) => getUrlDetails(tab.url));
  renderPicker("from");
  renderPicker("to");
  chrome.storage.sync.get(
    ["lstFromTabId", "lstToTabId", "lstFromWebsite", "lstToWebsite"],
    restoreSelections
  );
}

function createPicker(name) {
  const root = document.querySelector(`[data-picker="${name}"]`);
  const trigger = root.querySelector(".picker-trigger");
  const search = root.querySelector(".tab-search");
  trigger.addEventListener("click", () => togglePicker(name));
  search.addEventListener("input", () => renderPicker(name, search.value));
  search.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closePicker(name, true);
  });
  return {
    root,
    trigger,
    search,
    panel: root.querySelector(".picker-panel"),
    list: root.querySelector(".tab-list"),
    empty: root.querySelector(".empty-state"),
    error: root.querySelector(".error"),
    input: name === "from" ? fromInput : toInput,
  };
}

function renderPicker(name, query = "") {
  const picker = pickers[name];
  const normalizedQuery = query.trim().toLowerCase();
  const matchingTabs = state.tabs.filter((tab) => {
    const details = getUrlDetails(tab.url);
    return `${tab.title || ""} ${details.displayUrl}`
      .toLowerCase()
      .includes(normalizedQuery);
  });
  picker.list.replaceChildren();
  picker.empty.hidden = matchingTabs.length > 0;
  matchingTabs.forEach((tab) => {
    picker.list.appendChild(buildTabOption(tab, state[name]?.id === tab.id, name));
  });
}

function buildTabOption(tab, selected, pickerName) {
  const details = getUrlDetails(tab.url);
  const option = document.createElement("button");
  option.type = "button";
  option.className = "tab-option";
  option.setAttribute("role", "option");
  option.setAttribute("aria-selected", String(selected));
  option.dataset.tabId = tab.id;

  const icon = document.createElement("span");
  icon.className = "favicon";
  if (tab.favIconUrl) {
    const image = document.createElement("img");
    image.src = tab.favIconUrl;
    image.alt = "";
    image.addEventListener("error", () => image.remove());
    icon.appendChild(image);
  }

  const copy = document.createElement("span");
  copy.className = "tab-copy";
  const title = document.createElement("span");
  title.className = "tab-title";
  title.textContent = tab.title || details.hostname;
  const meta = document.createElement("span");
  meta.className = "tab-meta";
  meta.textContent = `${details.displayUrl}  •  Window ${getWindowNumber(tab.windowId)} · Tab ${tab.index + 1}`;
  copy.append(title, meta);
  option.append(icon, copy);

  if (tab.active) {
    const badge = document.createElement("span");
    badge.className = "active-badge";
    badge.textContent = "Active";
    option.appendChild(badge);
  }
  option.addEventListener("click", () => selectTab(pickerName, tab));
  return option;
}

function selectTab(name, tab) {
  state[name] = tab;
  pickers[name].input.value = String(tab.id);
  pickers[name].error.classList.remove("show");
  updateTrigger(name, tab);
  closePicker(name, true);
  renderPicker(name);
  statusElement.textContent = "";
}

function updateTrigger(name, tab) {
  const details = getUrlDetails(tab.url);
  const value = pickers[name].trigger.querySelector(`#${name}-value`);
  value.className = "selected-tab";
  value.replaceChildren();
  const title = document.createElement("span");
  title.className = "selected-title";
  title.textContent = tab.title || details.hostname;
  const url = document.createElement("span");
  url.className = "selected-url";
  url.textContent = `${details.displayUrl} · W${getWindowNumber(tab.windowId)}/T${tab.index + 1}`;
  value.append(title, url);
}

function togglePicker(name) {
  if (state.openPicker === name) {
    closePicker(name);
    return;
  }
  if (state.openPicker) closePicker(state.openPicker);
  const picker = pickers[name];
  picker.panel.hidden = false;
  picker.trigger.setAttribute("aria-expanded", "true");
  picker.root.classList.add("is-open");
  state.openPicker = name;
  picker.search.value = "";
  renderPicker(name);
  picker.search.focus();
}

function closePicker(name, returnFocus = false) {
  const picker = pickers[name];
  picker.panel.hidden = true;
  picker.trigger.setAttribute("aria-expanded", "false");
  picker.root.classList.remove("is-open");
  if (state.openPicker === name) state.openPicker = null;
  if (returnFocus) picker.trigger.focus();
}

function restoreSelections(saved) {
  const restore = (name, tabId, previousOrigin) => {
    const exactMatch = state.tabs.find(
      (tab) =>
        tab.id === tabId &&
        getUrlDetails(tab.url)?.origin === previousOrigin
    );
    const originMatch = state.tabs.find(
      (tab) => getUrlDetails(tab.url)?.origin === previousOrigin
    );
    const tab = exactMatch || originMatch;
    if (tab) selectTab(name, tab);
  };
  restore("from", saved.lstFromTabId, saved.lstFromWebsite);
  restore("to", saved.lstToTabId, saved.lstToWebsite);
}

async function handleTransfer() {
  if (!validateSelections()) return;
  transferButton.disabled = true;
  statusElement.className = "status";
  statusElement.textContent = "Transferring…";
  try {
    const response = await chrome.runtime.sendMessage({
      action: "transfer",
      field: {
        fromTabId: state.from.id,
        toTabId: state.to.id,
        fromWebsite: getUrlDetails(state.from.url).origin,
        toWebsite: getUrlDetails(state.to.url).origin,
      },
    });
    if (!response?.success) throw new Error(response?.error || "Transfer failed");
    statusElement.className = "status success";
    statusElement.textContent = "Storage transferred successfully.";
  } catch (error) {
    statusElement.className = "status failure";
    statusElement.textContent = error.message || "Could not transfer storage.";
  } finally {
    transferButton.disabled = false;
  }
}

function validateSelections() {
  let valid = true;
  ["from", "to"].forEach((name) => {
    const missing = !state[name];
    pickers[name].error.classList.toggle("show", missing);
    if (missing) valid = false;
  });
  if (valid && state.from.id === state.to.id) {
    pickers.to.error.textContent = "Choose a different destination tab.";
    pickers.to.error.classList.add("show");
    valid = false;
  } else {
    pickers.to.error.textContent = "Choose a destination tab.";
  }
  return valid;
}

function getUrlDetails(url) {
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    const path = parsed.pathname === "/" ? "" : parsed.pathname;
    return {
      origin: parsed.origin,
      hostname: parsed.hostname,
      displayUrl: `${parsed.host}${path}${parsed.search}`,
    };
  } catch {
    return null;
  }
}

function getWindowNumber(windowId) {
  const windowIds = [...new Set(state.tabs.map((tab) => tab.windowId))];
  return windowIds.indexOf(windowId) + 1;
}

transferButton.addEventListener("click", handleTransfer);
document.addEventListener("click", (event) => {
  if (state.openPicker && !pickers[state.openPicker].root.contains(event.target)) {
    closePicker(state.openPicker);
  }
});
