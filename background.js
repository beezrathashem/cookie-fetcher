/** @format */

// const periodInMinutes = 0.157; // 10 seconds
// const periodInMinutes = 0.333; // 20 seconds
const periodInMinutes = 12; // 20 seconds

let capturedAuthHeaders = null;
let capturedCookies = null;

// Add listeners for both endpoints
chrome.webRequest.onSendHeaders.addListener(
  (details) => {
    console.log("Intercepted request to:", details.url);
    if (details.requestHeaders) {
      // Log all headers for debugging
      console.log("All request headers:", details.requestHeaders);

      // Capture Authorization header
      const authHeader = details.requestHeaders.find(
        (h) => h.name.toLowerCase() === "authorization"
      );
      if (authHeader) {
        console.log("Found new Authorization header:", authHeader.value);
        // Only update if we don't have one or if this is a SAPISIDHASH
        if (!capturedAuthHeaders || authHeader.value.includes("SAPISIDHASH")) {
          capturedAuthHeaders = { Authorization: authHeader.value };
        }
      }

      // Capture Cookie header
      const cookieHeader = details.requestHeaders.find(
        (h) => h.name.toLowerCase() === "cookie"
      );
      if (cookieHeader) {
        console.log("Found new Cookie header:", cookieHeader.value);
        capturedCookies = cookieHeader.value;
      }
    }
  },
  {
    urls: [
      "https://studio.youtube.com/youtubei/v1/att/get?alt=json",
      "https://studio.youtube.com/youtubei/v1/creator/*",
    ],
  },
  ["requestHeaders"]
);

// Function to refresh the active YouTube tab
async function refreshYouTubeTab() {
  try {
    console.log("Starting refreshYouTubeTab function...");
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    console.log("Current tab:", tab);

    if (tab && tab.url.includes("youtube.com")) {
      console.log("Refreshing YouTube tab:", tab.url);

      // Use the captured auth headers if available
      console.log("Using captured auth headers:", capturedAuthHeaders);

      // Retrieve cookies and send them to the content script along with auth headers
      await retrieveCookiesAndSendToContent(tab.id, capturedAuthHeaders);

      // Refresh the page after a delay
      setTimeout(() => {
        console.log("Executing page reload...");
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => location.reload(),
        });
      }, 3000);
    } else {
      console.log("Current tab is not a YouTube page:", tab?.url);
    }
  } catch (error) {
    console.error("Error in refreshYouTubeTab:", error);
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
    cookieData += `${cookie.domain}\t${cookie.hostOnly ? "FALSE" : "TRUE"}\t${cookie.path}\t${
      cookie.secure ? "TRUE" : "FALSE"
    }\t${expiration}\t${cookie.name}\t${cookie.value}\n`;
  });
  return cookieData;
}

// Update retrieveCookiesAndSendToContent to accept authHeaders
async function retrieveCookiesAndSendToContent(tabId, authHeaders) {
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
      const cookiesTxt = allCookies;
      console.log("Final cookies to be sent:", { cookiesTxt });

      // Call the API to upload cookies with auth headers
      await uploadCookiesToAPI(cookiesTxt, authHeaders);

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

// Update uploadCookiesToAPI to log more details
async function uploadCookiesToAPI(cookiesTxt, authHeaders) {
  try {
    const apiUrl = "https://api.video.bhtorah.org/databridge/studio-cookies";

    // Log what we're about to send
    console.log("Preparing to send to API:", {
      capturedAuthHeaders,
      authHeaders,
      capturedCookies: capturedCookies
        ? capturedCookies.substring(0, 100) + "..."
        : null,
    });

    const response = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(capturedAuthHeaders || authHeaders),
      },
      body: JSON.stringify({
        cookies: capturedCookies || cookiesTxt,
        authorization: capturedAuthHeaders || authHeaders,
      }),
    });

    if (response.ok) {
      const responseData = await response.json();
      console.log("API Response:", responseData);
    } else {
      console.error(
        "Failed to upload cookies and authorization to API:",
        response.statusText
      );
    }
  } catch (error) {
    console.error("Error uploading cookies and authorization to API:", error);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "toggleRefresh") {
    if (message.enable) {
      console.log(`Creating alarm with period: ${periodInMinutes} minutes`);
      chrome.alarms.create("refreshYouTubeTabAlarm", {
        periodInMinutes,
        delayInMinutes: 0, // Start immediately
      });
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
  console.log("Alarm triggered:", alarm);
  if (alarm.name === "refreshYouTubeTabAlarm") {
    console.log("Executing refresh cycle...");
    refreshYouTubeTab();
  }
});

// Add immediate refresh when extension loads
console.log("Background script loaded, triggering initial refresh...");
refreshYouTubeTab();
