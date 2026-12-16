/** @format */

const periodInMinutes = 0.157; // 10 seconds - back to original timing
// const periodInMinutes = 5; // 5 minutes - too slow

const DEFAULT_API_DOMAIN = "https://api.video.bhtorah.org";
const MAX_UPLOAD_RETRIES = 2;

// Store dynamic values received from popup
let appId;
let apiUrl;

// Initialize or retrieve the persistent app ID and API URL
chrome.storage.local.get(["appId", "apiUrl"], function (result) {
  if (result.appId) {
    appId = result.appId;
    console.log(`Retrieved existing application ID: ${appId}`);
  } else {
    // Generate a new ID only if one doesn't exist
    appId = `cookie-fetcher-${Date.now()}-${Math.random()
      .toString(36)
      .substring(2, 10)}`;
    chrome.storage.local.set({ appId: appId }, function () {
      console.log(`New application ID generated and stored: ${appId}`);
    });
  }

  if (result.apiUrl) {
    // Convert stored domain to full API URL
    let storedDomain = result.apiUrl;
    // Remove any trailing slash and endpoint if accidentally stored
    storedDomain = storedDomain
      .replace(/\/+$/, "")
      .replace(/\/databridge\/cookies$/, "");
    // Migrate away from raw Heroku hostname (wrong default from earlier debugging)
    if (storedDomain.includes("herokuapp.com")) {
      storedDomain = DEFAULT_API_DOMAIN;
      chrome.storage.local.set({ apiUrl: storedDomain });
      console.log(`Migrated stored API domain off Heroku → ${storedDomain}`);
    }
    apiUrl = storedDomain + "/databridge/cookies";
    console.log(`Retrieved existing API domain: ${storedDomain}`);
    console.log(`Full API URL: ${apiUrl}`);
  } else {
    // Set default API domain if none exists
    apiUrl = DEFAULT_API_DOMAIN + "/databridge/cookies";
    chrome.storage.local.set({ apiUrl: DEFAULT_API_DOMAIN }, function () {
      console.log(`Default API domain set: ${DEFAULT_API_DOMAIN}`);
      console.log(`Full API URL will be: ${apiUrl}`);
    });
  }
});

const ALARM = "refreshYouTubeTabAlarm";

// Uploading stops being silent: green ON while uploads succeed, red ! when not.
function setBadge(ok, detail) {
  chrome.action.setBadgeText({ text: ok ? "ON" : "!" });
  chrome.action.setBadgeBackgroundColor({ color: ok ? "#4caf50" : "#f44336" });
  chrome.action.setTitle({ title: `YouTube Cookie Fetcher: ${detail}` });
}

// The extension reloads its own pinned YouTube tab, so uploads no longer depend
// on which tab or window is in front, and tabs someone is using are left alone.
async function getRefreshTab() {
  const { refreshTabId } = await chrome.storage.session.get("refreshTabId");
  if (refreshTabId !== undefined) {
    const tab = await chrome.tabs.get(refreshTabId).catch(() => null);
    if (tab) return { tab, created: false };
  }
  // After a Chrome restart tab ids change; reuse the restored pinned tab.
  const pinned = await chrome.tabs.query({
    url: "https://www.youtube.com/*",
    pinned: true,
  });
  const tab =
    pinned[0] ||
    (await chrome.tabs.create({
      url: "https://www.youtube.com/",
      active: false,
      pinned: true,
    }));
  await chrome.storage.session.set({ refreshTabId: tab.id });
  return { tab, created: !pinned[0] };
}

let refreshing = false;

async function refreshYouTubeTab() {
  if (refreshing) return;
  refreshing = true;
  try {
    // Upload first: it must work even if the tab cannot be opened or reloaded.
    let uploadError;
    try {
      await uploadCurrentCookies();
      setBadge(true, `last upload ${new Date().toLocaleString()}`);
    } catch (error) {
      uploadError = error;
      console.error("Cookie upload failed:", error);
      setBadge(false, error.message);
    }

    // Reloading keeps the session rotating; the next run uploads the result.
    try {
      const { tab, created } = await getRefreshTab();
      if (!created) await chrome.tabs.reload(tab.id);
    } catch (error) {
      console.error("Could not reload the YouTube tab:", error);
    }

    if (uploadError) throw uploadError;
  } finally {
    refreshing = false;
  }
}

async function uploadCurrentCookies() {
  const youtubeDomains = [
    ".youtube.com",
    "youtube.com",
    ".www.youtube.com",
    "www.youtube.com",
    ".ssyoutube.com",
    "ssyoutube.com",
    ".m.youtube.com",
    "m.youtube.com",
  ];

  const allCookies = [];
  for (const domain of youtubeDomains) {
    allCookies.push(...(await chrome.cookies.getAll({ domain })));
  }

  // Signed out: don't replace the server's cookies with anonymous ones.
  if (!allCookies.some((cookie) => cookie.name === "LOGIN_INFO")) {
    throw new Error("YouTube is signed out in this Chrome profile");
  }

  await uploadCookiesToAPI(prepareCookiesTxt(allCookies));
}

// Prepare cookies for .txt format
function prepareCookiesTxt(cookies) {
  let cookieData =
    "# Netscape HTTP Cookie File\n# This is a generated file!\n\n";
  cookies.forEach((cookie) => {
    let expiration = cookie.expirationDate
      ? parseInt(cookie.expirationDate)
      : 0;
    cookieData += `${cookie.domain}\t${cookie.hostOnly ? "FALSE" : "TRUE"}\t${
      cookie.path
    }\t${cookie.secure ? "TRUE" : "FALSE"}\t${expiration}\t${cookie.name}\t${
      cookie.value
    }\n`;
  });
  return cookieData;
}

// An alarm can wake the worker before the storage read at the top finishes.
// Read storage here too, so it never uploads under a new random app ID.
async function ensureApiConfig() {
  if (appId && apiUrl) return;
  const stored = await chrome.storage.local.get(["appId", "apiUrl"]);
  if (!appId) {
    if (!stored.appId) throw new Error("No App ID yet: open the popup and click Start");
    appId = stored.appId;
  }
  if (!apiUrl) {
    apiUrl = `${stored.apiUrl || DEFAULT_API_DOMAIN}/databridge/cookies`;
  }
}

async function ensureHostAccess(targetUrl) {
  let originPattern;
  try {
    const { origin } = new URL(targetUrl);
    originPattern = `${origin}/*`;
  } catch {
    throw new Error(`Invalid API URL: ${targetUrl}`);
  }

  // permissions.request() requires a user gesture — only check here.
  // Popup requests access on Start; if Site access is restricted, fail clearly.
  const hasPermission = await chrome.permissions.contains({
    origins: [originPattern],
  });

  if (!hasPermission) {
    throw new Error(
      `Host permission missing for ${originPattern}. Open the extension popup and click Start, or in chrome://extensions set Site access to allow that origin.`
    );
  }
}

// Function to upload cookies to API
async function uploadCookiesToAPI(cookiesTxt) {
  await ensureApiConfig();

  const payload = JSON.stringify({ cookies: cookiesTxt });
  let lastError;

  for (let attempt = 1; attempt <= MAX_UPLOAD_RETRIES; attempt++) {
    try {
      console.log(
        `Uploading cookies to: ${apiUrl} with App ID: ${appId} (retry ${attempt}/${MAX_UPLOAD_RETRIES})`
      );

      await ensureHostAccess(apiUrl);

      const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-App-ID": appId,
        },
        body: payload,
      });

      if (response.ok) {
        console.log(
          `Cookies uploaded to API successfully (status=${response.status})`
        );
        return;
      }

      const responseText = await response.text().catch(() => "");
      lastError = new Error(
        `HTTP ${response.status} ${response.statusText}${
          responseText ? `: ${responseText.slice(0, 200)}` : ""
        }`
      );
      console.error("Failed to upload cookies to API:", lastError.message);
    } catch (error) {
      lastError = error;
      console.error("Error uploading cookies to API:", error);
    }

    if (attempt < MAX_UPLOAD_RETRIES) {
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }

  throw lastError || new Error("Cookie upload failed");
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "toggleRefresh") {
    // Store the API URL and App ID when enabling refresh
    if (message.enable && message.apiUrl && message.appId) {
      apiUrl = message.apiUrl; // This is already the full URL from popup.js
      appId = message.appId;
      // Extract domain for storage (remove the endpoint part)
      const domainForStorage = message.apiUrl.replace(
        /\/databridge\/cookies$/,
        ""
      );
      // Store both values persistently
      chrome.storage.local.set(
        {
          appId: appId,
          apiUrl: domainForStorage,
        },
        function () {
          console.log(`API URL set to: ${apiUrl}`);
          console.log(`App ID set to: ${appId}`);
          console.log(`Domain stored: ${domainForStorage}`);
        }
      );
    }

    if (message.enable) {
      chrome.storage.local.set({ autoRefresh: true });
      chrome.alarms.create(ALARM, { periodInMinutes });
      console.log("Auto-refresh enabled");
    } else {
      stopAutoRefresh();
      console.log("Auto-refresh disabled");
    }
    sendResponse({ success: true });
  } else if (message.action === "stopRefresh") {
    stopAutoRefresh();
    console.log("Auto-refresh stopped");
    sendResponse({ success: true });
  } else if (message.action === "initialCookieUpload") {
    // Store the API URL and App ID for initial upload
    if (message.apiUrl && message.appId) {
      apiUrl = message.apiUrl; // This is already the full URL from popup.js
      appId = message.appId;
      // Extract domain for storage (remove the endpoint part)
      const domainForStorage = message.apiUrl.replace(
        /\/databridge\/cookies$/,
        ""
      );
      // Store both values persistently
      chrome.storage.local.set(
        {
          appId: appId,
          apiUrl: domainForStorage,
        },
        function () {
          console.log(`API URL set to: ${apiUrl}`);
          console.log(`App ID set to: ${appId}`);
          console.log(`Domain stored: ${domainForStorage}`);
        }
      );
    }

    refreshYouTubeTab()
      .then(() => {
        sendResponse({ success: true });
      })
      .catch((error) => {
        console.error("Failed to perform initial cookie upload:", error);
        sendResponse({ success: false });
      });
    return true; // Required for asynchronous sendResponse
  }
  return true;
});

function stopAutoRefresh() {
  chrome.storage.local.set({ autoRefresh: false });
  chrome.alarms.clear(ALARM);
  chrome.action.setBadgeText({ text: "" });
}

// Chrome can drop alarms on restart or extension reload; put ours back.
async function resumeAutoRefresh() {
  const { autoRefresh } = await chrome.storage.local.get("autoRefresh");
  if (autoRefresh && !(await chrome.alarms.get(ALARM))) {
    chrome.alarms.create(ALARM, { periodInMinutes });
  }
}
chrome.runtime.onStartup.addListener(resumeAutoRefresh);
chrome.runtime.onInstalled.addListener(resumeAutoRefresh);

// Alarm listener to trigger the refresh
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) {
    refreshYouTubeTab().catch(() => {}); // already logged and on the badge
  }
});
