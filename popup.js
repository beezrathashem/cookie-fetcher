/** @format */

// Get the button and status elements
const toggleButton = document.getElementById("toggleButton");
const statusText = document.getElementById("status");

// Function to update the status text
function updateStatus(enabled) {
  statusText.textContent = `Status: ${enabled ? "ON" : "OFF"}`;
}

// Add event listener to the button
toggleButton.addEventListener("click", () => {
  chrome.runtime.sendMessage({ action: "toggleRefresh" }, (response) => {
    if (response.success) {
      updateStatus(response.enabled);
    } else {
      console.error("Failed to toggle auto-refresh");
    }
  });
});

// Initialize the status text on popup load
chrome.runtime.sendMessage({ action: "getStatus" }, (response) => {
  updateStatus(response.enabled);
});
