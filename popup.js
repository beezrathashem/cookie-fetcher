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
  chrome.storage.local.get(["appId", "apiUrl"], function (result) {
    if (result.appId) {
      appIdInput.value = result.appId;
    }
    if (result.apiUrl) {
      apiUrlInput.value = result.apiUrl;
    }
  });

  startButton.addEventListener("click", async () => {
    const apiUrl = apiUrlInput.value.trim();
    const appId = appIdInput.value.trim();

    // Validate inputs
    if (!apiUrl) {
      alert("Please enter a valid API URL");
      return;
    }

    if (!appId) {
      alert("Please enter an App ID");
      return;
    }

    // Validate URL format
    try {
      new URL(apiUrl);
    } catch (e) {
      alert("Please enter a valid URL format");
      return;
    }

    if (!isActive) {
      isActive = true;
      statusText.textContent = "Status: Active";

      // Store the app ID and API URL for future use
      chrome.storage.local.set(
        {
          appId: appId,
          apiUrl: apiUrl,
        },
        function () {
          console.log(`App ID stored: ${appId}`);
          console.log(`API URL stored: ${apiUrl}`);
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
