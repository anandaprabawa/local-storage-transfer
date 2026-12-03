chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === chrome.runtime.OnInstalledReason.INSTALL) {
    chrome.storage.sync.set({
      lstFromTabId: null,
      lstToTabId: null,
      lstFromWebsite: "",
      lstToWebsite: "",
    });
  }
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action !== "transfer") return;

  const { fromTabId, toTabId, fromWebsite, toWebsite } = request.field;
  chrome.storage.sync.set(
    { lstFromTabId: fromTabId, lstToTabId: toTabId, lstFromWebsite: fromWebsite, lstToWebsite: toWebsite },
    async () => {
      try {
        await transferLocalStorage(fromTabId, toTabId, fromWebsite);
        sendResponse({ success: true });
      } catch (error) {
        sendResponse({
          success: false,
          error: error.message || "The transfer could not be completed.",
        });
      }
    }
  );
  return true;
});

/** Transfer local storage items between two exact tabs. */
async function transferLocalStorage(fromTabId, toTabId, fromWebsite) {
  const localStorageItems = await getSourceLocalStorage(fromTabId);
  await setLocalStorageOnDestination(toTabId, localStorageItems);
  await sendConsoleMessageToTab(
    toTabId,
    `[LST] Local storage has been updated from "${fromWebsite}".`
  );
}

async function getSourceLocalStorage(tabId) {
  await ensureTabExists(tabId);
  return executeScript({
    target: { tabId },
    function: execScriptGetLocalStorage,
  });
}

function execScriptGetLocalStorage() {
  return Array.from(Array(localStorage.length).keys()).map((idx) => {
    const key = localStorage.key(idx);
    const value = localStorage.getItem(key);
    return { key, value };
  });
}

async function setLocalStorageOnDestination(tabId, items) {
  await ensureTabExists(tabId);
  await executeScript({
    target: { tabId },
    function: execScriptPutLocalStorage,
    args: [items],
  });
}

function execScriptPutLocalStorage(items) {
  for (const item of items) {
    localStorage.setItem(item.key, item.value);
  }
}

async function sendConsoleMessageToTab(tabId, message) {
  await executeScript({
    target: { tabId },
    function: execConsoleMessage,
    args: [message],
  });
}

function execConsoleMessage(message) {
  console.log(message);
}

async function ensureTabExists(tabId) {
  try {
    return await chrome.tabs.get(tabId);
  } catch {
    throw new Error("One of the selected tabs is no longer open.");
  }
}

function executeScript(options) {
  return new Promise((resolve, reject) => {
    chrome.scripting.executeScript(options, (injectionResults) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(injectionResults.at(0)?.result);
    });
  });
}
