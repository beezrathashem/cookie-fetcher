/** @format */

document.addEventListener("DOMContentLoaded", () => {
  const startButton = document.getElementById("startButton");
  const pauseButton = document.getElementById("pauseButton");
  const stopButton = document.getElementById("stopButton");
  const statusText = document.getElementById("status");

  let isActive = false;

  startButton.addEventListener("click", async () => {
    if (!isActive) {
      isActive = true;
      statusText.textContent = "Status: Active";

      // Trigger the initial cookie download and upload by sending a message to background.js
      chrome.runtime.sendMessage(
        { action: "initialCookieUpload" },
        (response) => {
          if (response.success) {
            console.log("Initial cookie upload triggered successfully.");
          } else {
            console.error("Failed to trigger initial cookie upload.");
          }
        }
      );

      toggleAutoRefresh(true);
      startButton.style.display = "none";
      pauseButton.style.display = "inline-block";
      stopButton.style.display = "inline-block";
    }
  });

  pauseButton.addEventListener("click", () => {
    if (isActive) {
      isActive = false;
      statusText.textContent = "Status: Paused";
      toggleAutoRefresh(false);
      startButton.style.display = "inline-block";
      pauseButton.style.display = "none";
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
    }
  });

  function toggleAutoRefresh(enable) {
    chrome.runtime.sendMessage(
      { action: "toggleRefresh", enable },
      (response) => {
        if (response.success) {
          console.log("Auto-refresh toggled");
        } else {
          console.error("Failed to toggle auto-refresh");
        }
      }
    );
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
