/** @format */

const periodInMinutes = 0.157; // 10 seconds - back to original timing
// const periodInMinutes = 5; // 5 minutes - too slow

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
    apiUrl = storedDomain + "/databridge/cookies";
    console.log(`Retrieved existing API domain: ${storedDomain}`);
    console.log(`Full API URL: ${apiUrl}`);
  } else {
    // Set default API domain if none exists
    const defaultDomain = "https://api.video.bhtorah.org";
    apiUrl = defaultDomain + "/databridge/cookies";
    chrome.storage.local.set({ apiUrl: defaultDomain }, function () {
      console.log(`Default API domain set: ${defaultDomain}`);
      console.log(`Full API URL will be: ${apiUrl}`);
    });
  }
});

// Function to refresh the active YouTube tab
async function refreshYouTubeTab() {
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (tab && tab.url.includes("youtube.com")) {
      console.log("Refreshing YouTube tab:", tab.url);

      // Retrieve cookies and send them to the content script
      await retrieveCookiesAndSendToContent(tab.id);

      // Refresh the page after a 3-second delay
      setTimeout(
        () =>
          chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => location.reload(),
          }),
        10000
      );
    } else {
      console.error("The active tab is not a YouTube page.");
    }
  } catch (error) {
    console.error("Error refreshing YouTube tab:", error);
  }
}

async function retrieveCookiesAndSendToContent(tabId) {
  try {
    console.log("Attempting to retrieve cookies from all domains...");

    // Include all relevant domains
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

    let allCookies = [];

    for (const domain of youtubeDomains) {
      const domainCookies = await chrome.cookies.getAll({ domain });
      console.log(`Cookies from ${domain}:`, domainCookies);
      allCookies.push(...domainCookies);
    }

    if (allCookies.length > 0) {
      const cookiesTxt = prepareCookiesTxt(allCookies);
      console.log("Final cookies to be sent:", { cookiesTxt });

      // Call the API to upload cookies
      await uploadCookiesToAPI(cookiesTxt);

      // Send the message to the content script (if needed)
      chrome.tabs.get(tabId, (tab) => {
        if (chrome.runtime.lastError || !tab) {
          console.error("Could not get tab information or tab was closed.");
        } else {
          chrome.tabs.sendMessage(
            tabId,
            { action: "uploadCookies", cookiesTxt },
            (response) => {
              if (chrome.runtime.lastError) {
                console.error(
                  "Could not send message to content script:",
                  chrome.runtime.lastError
                );
              } else {
                console.log("Message sent successfully to content script.");
              }
            }
          );
        }
      });
    } else {
      console.error("No YouTube-related cookies found.");
    }
  } catch (error) {
    console.error("Error retrieving cookies:", error);
  }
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

// Function to upload cookies to API
async function uploadCookiesToAPI(cookiesTxt) {
  try {
    console.log(`Uploading cookies to: ${apiUrl} with App ID: ${appId}`);

    const response = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-App-ID": appId,
      },
      body: JSON.stringify({ cookies: cookiesTxt }),
    });

    if (response.ok) {
      console.log("Cookies uploaded to API successfully");
    } else {
      console.error("Failed to upload cookies to API:", response.statusText);
    }
  } catch (error) {
    console.error("Error uploading cookies to API:", error);
  }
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
      chrome.alarms.create("refreshYouTubeTabAlarm", { periodInMinutes });
      console.log("Auto-refresh enabled");
    } else {
      chrome.alarms.clear("refreshYouTubeTabAlarm");
      console.log("Auto-refresh disabled");
    }
    sendResponse({ success: true });
  } else if (message.action === "stopRefresh") {
    chrome.alarms.clear("refreshYouTubeTabAlarm");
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

// Alarm listener to trigger the refresh
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "refreshYouTubeTabAlarm") {
    refreshYouTubeTab();
  }
});
