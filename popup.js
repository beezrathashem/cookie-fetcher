/** @format */

document.addEventListener("DOMContentLoaded", () => {
  const startButton = document.getElementById("startButton");
  const pauseButton = document.getElementById("pauseButton");
  const stopButton = document.getElementById("stopButton");
  const statusText = document.getElementById("status");
  const apiUrlInput = document.getElementById("apiUrl");
  const appIdInput = document.getElementById("appId");

  let isActive = false;

  // Load existing app ID and API URL from storage if available
  chrome.storage.local.get(["appId", "apiUrl", "autoRefresh"], function (result) {
    if (result.appId) {
      appIdInput.value = result.appId;
    }
    if (result.apiUrl) {
      apiUrlInput.value = result.apiUrl;
    }
    // Reopening the popup used to show Inactive even while running.
    if (result.autoRefresh) {
      isActive = true;
      statusText.textContent = "Status: Active";
      startButton.style.display = "none";
      pauseButton.style.display = "inline-block";
      stopButton.style.display = "inline-block";
      apiUrlInput.disabled = true;
      appIdInput.disabled = true;
    }
  });

  startButton.addEventListener("click", async () => {
    const apiDomain = apiUrlInput.value.trim();
    const appId = appIdInput.value.trim();

    // Validate inputs
    if (!apiDomain) {
      alert("Please enter a valid API domain");
      return;
    }

    if (!appId) {
      alert("Please enter an App ID");
      return;
    }

    // Validate URL format
    try {
      new URL(apiDomain);
    } catch (e) {
      alert("Please enter a valid domain URL format");
      return;
    }

    // Construct the full API URL by appending the endpoint
    let apiUrl = apiDomain;
    // Remove any trailing slash and the endpoint if accidentally included
    apiUrl = apiUrl.replace(/\/+$/, "").replace(/\/databridge\/cookies$/, "");
    // Add the endpoint
    apiUrl += "/databridge/cookies";

    // Request host access on user gesture (required for MV3 fetch to API).
    try {
      const { origin } = new URL(apiUrl);
      const originPattern = `${origin}/*`;
      const hasPermission = await chrome.permissions.contains({
        origins: [originPattern],
      });
      if (!hasPermission) {
        const granted = await chrome.permissions.request({
          origins: [originPattern],
        });
        if (!granted) {
          alert(
            `Permission denied for ${origin}. Allow site access for the API domain and try again.`
          );
          return;
        }
      }
    } catch (e) {
      alert(`Could not verify API host permission: ${e.message || e}`);
      return;
    }

    if (!isActive) {
      isActive = true;
      statusText.textContent = "Status: Active";

      // Store the app ID and API domain for future use
      const domainForStorage = apiDomain
        .replace(/\/+$/, "")
        .replace(/\/databridge\/cookies$/, "");
      chrome.storage.local.set(
        {
          appId: appId,
          apiUrl: domainForStorage,
        },
        function () {
          console.log(`App ID stored: ${appId}`);
          console.log(`API domain stored: ${domainForStorage}`);
          console.log(`Full API URL will be: ${apiUrl}`);
        }
      );

      // Trigger the initial cookie download and upload by sending a message to background.js
      chrome.runtime.sendMessage(
        {
          action: "initialCookieUpload",
          apiUrl: apiUrl,
          appId: appId,
        },
        (response) => {
          if (response.success) {
            console.log("Initial cookie upload triggered successfully.");
          } else {
            console.error("Failed to trigger initial cookie upload.");
          }
        }
      );

      toggleAutoRefresh(true, apiUrl, appId);
      startButton.style.display = "none";
      pauseButton.style.display = "inline-block";
      stopButton.style.display = "inline-block";

      // Disable input fields while active
      apiUrlInput.disabled = true;
      appIdInput.disabled = true;
    }
  });

  pauseButton.addEventListener("click", () => {
    if (isActive) {
      isActive = false;
      statusText.textContent = "Status: Paused";
      toggleAutoRefresh(false);
      startButton.style.display = "inline-block";
      pauseButton.style.display = "none";

      // Re-enable input fields when paused
      apiUrlInput.disabled = false;
      appIdInput.disabled = false;
    }
  });

  stopButton.addEventListener("click", () => {
    if (isActive) {
      isActive = false;
      statusText.textContent = "Status: Inactive";
      stopAutoRefresh();
      startButton.style.display = "inline-block";
      pauseButton.style.display = "none";
      stopButton.style.display = "none";

      // Re-enable input fields when stopped
      apiUrlInput.disabled = false;
      appIdInput.disabled = false;
    }
  });

  function toggleAutoRefresh(enable, apiUrl = null, appId = null) {
    const message = { action: "toggleRefresh", enable };
    if (enable && apiUrl && appId) {
      message.apiUrl = apiUrl;
      message.appId = appId;
    }

    chrome.runtime.sendMessage(message, (response) => {
      if (response.success) {
        console.log("Auto-refresh toggled");
      } else {
        console.error("Failed to toggle auto-refresh");
      }
    });
  }

  function stopAutoRefresh() {
    chrome.runtime.sendMessage({ action: "stopRefresh" }, (response) => {
      if (response.success) {
        console.log("Auto-refresh stopped");
      } else {
        console.error("Failed to stop auto-refresh");
      }
    });
  }
});
