let recordedData = [];
let sensorEnabled = false;
let lastRecordTime = 0; // Track last record time to enforce 1-minute gap

// Custom formula: feet = (-5/25) * cm + 6
// where 30 cm → 0 feet and 5 cm → 5 feet
function calculateWaterDepth(distanceCm) {
  const waterDepthFeet = (-5 / 25) * distanceCm + 6;
  return Math.round(waterDepthFeet * 100) / 100; // Round to 2 decimal places
}

document.addEventListener("DOMContentLoaded", () => {
  // Initialize theme based on user preference
  const prefersDarkScheme = window.matchMedia(
    "(prefers-color-scheme: dark)"
  ).matches;
  if (prefersDarkScheme) {
    document.body.setAttribute("data-theme", "dark");
    document.getElementById("theme-toggle").innerText = "Switch to Light Mode";
  }

  // Set default date range (last 7 days to today)
  const today = new Date();
  const weekAgo = new Date(today);
  weekAgo.setDate(today.getDate() - 7);

  document.getElementById("end-date").value = today.toISOString().split("T")[0];
  document.getElementById("start-date").value = weekAgo
    .toISOString()
    .split("T")[0];

  // Fetch initial sensor state
  fetchSensorStatus();

  // Fetch initial DFPlayer sleep status
  fetchSleepStatus();

  // Add click event listener to the toggleSleep button
  document.getElementById("toggleSleep").addEventListener("click", toggleSleep);

  // Poll for latest data every 5 seconds if sensor is ON
  setInterval(fetchLatestData, 5000);
});

// Fetch sensor status from the ESP32
async function fetchSensorStatus() {
  try {
    const response = await fetch("/sensor_status");
    const data = await response.json();
    sensorEnabled = data.status;
    document.getElementById("status-text").innerText = sensorEnabled
      ? "ON"
      : "OFF";
  } catch (error) {
    console.error("Error fetching sensor status:", error);
    document.getElementById("status-text").innerText = "ERROR";
  }
}

function toggleSensor() {
  fetch("/toggle_sensor")
    .then((response) => {
      if (!response.ok) throw new Error("Failed to toggle sensor");
      return response.text();
    })
    .then((status) => {
      fetchSensorStatus(); // Fetch the updated status instead of toggling locally
    })
    .catch((error) => alert(error));
}

function addRow(record) {
  const table = document
    .getElementById("data-table")
    .getElementsByTagName("tbody")[0];
  const newRow = table.insertRow();
  newRow.insertCell(0).innerText = record.timestamp;
  newRow.insertCell(1).innerText = record.distance;

  // Display water depth or N/A if negative
  const waterDepthCell = newRow.insertCell(2);
  if (record.waterDepth >= 0) {
    waterDepthCell.innerText = record.waterDepth.toFixed(2);
    waterDepthCell.className = "success-text";
  } else {
    waterDepthCell.innerText = "N/A (No flood)";
    waterDepthCell.className = "warning-text";
  }

  newRow.insertCell(3).innerHTML =
    '<input type="checkbox" class="delete-checkbox">';
}

// Function to fetch the latest data from the server
async function fetchLatestData() {
  if (!sensorEnabled) return; // Don't fetch if sensor is off

  try {
    const response = await fetch("/distance");
    if (!response.ok) {
      throw new Error("Failed to fetch distance data");
    }

    const data = await response.json();

    if (data.status) {
      const currentTime = Date.now();
      const waterDepth = calculateWaterDepth(data.distance);

      // Check if enough time has passed since last record (1 minute = 60000 ms)
      if (currentTime - lastRecordTime >= 60000) {
        // Only record if water depth is positive (indicating flood)
        if (waterDepth >= 0) {
          const record = {
            timestamp: new Date().toLocaleString(),
            distance: data.distance,
            waterDepth: waterDepth,
          };

          // Add to our recordedData array
          recordedData.push(record);

          // Add a new row to the table
          addRow(record);

          // Update last record time
          lastRecordTime = currentTime;

          console.log(
            `New flood reading recorded: ${waterDepth.toFixed(2)} feet (${
              data.distance
            } cm)`
          );
        } else {
          console.log(
            `No flood detected: Water depth would be ${waterDepth.toFixed(
              2
            )} feet (${data.distance} cm) - not recording`
          );
          // Still update the last record time to maintain the 1-minute gap
          lastRecordTime = currentTime;
        }
      } else {
        const timeRemaining = Math.ceil(
          (60000 - (currentTime - lastRecordTime)) / 1000
        );
        console.log(
          `Waiting ${timeRemaining} seconds before next potential record`
        );
      }
    }
  } catch (error) {
    console.error("Error fetching latest data:", error);
  }
}

function filterRecords() {
  const startDate = document.getElementById("start-date").value;
  const endDate = document.getElementById("end-date").value;

  if (!startDate || !endDate) {
    alert("Please select both start and end dates.");
    return;
  }

  if (new Date(startDate) > new Date(endDate)) {
    alert("Start date cannot be later than end date.");
    return;
  }

  const tableBody = document
    .getElementById("data-table")
    .getElementsByTagName("tbody")[0];
  tableBody.innerHTML = "";

  const filteredData = recordedData.filter((record) => {
    const recordDate = new Date(record.timestamp);
    const filterStartDate = new Date(startDate);
    const filterEndDate = new Date(endDate);

    // Set time to beginning of day for start date and end of day for end date
    filterStartDate.setHours(0, 0, 0, 0);
    filterEndDate.setHours(23, 59, 59, 999);

    return recordDate >= filterStartDate && recordDate <= filterEndDate;
  });

  if (filteredData.length === 0) {
    const tableBody = document
      .getElementById("data-table")
      .getElementsByTagName("tbody")[0];
    const noDataRow = tableBody.insertRow();
    const noDataCell = noDataRow.insertCell(0);
    noDataCell.colSpan = 4;
    noDataCell.innerText = "No records found for the selected date range.";
    noDataCell.style.fontStyle = "italic";
    noDataCell.style.color = "var(--text-color)";
  } else {
    filteredData.forEach((record) => addRow(record));
  }
}

function showAllRecords() {
  const tableBody = document
    .getElementById("data-table")
    .getElementsByTagName("tbody")[0];
  tableBody.innerHTML = "";
  recordedData.forEach((record) => addRow(record));
}

function clearFilter() {
  document.getElementById("start-date").value = "";
  document.getElementById("end-date").value = "";
  showAllRecords();
}

function confirmDeleteSelected() {
  const checkboxes = document.querySelectorAll(".delete-checkbox:checked");
  if (checkboxes.length === 0) {
    alert("No records selected for deletion.");
    return;
  }
  const confirmed = confirm(
    `Are you sure you want to delete ${checkboxes.length} selected record(s)?`
  );
  if (confirmed) {
    checkboxes.forEach((checkbox) => {
      const row = checkbox.closest("tr");
      // Find the index in recordedData and remove it
      const timestamp = row.cells[0].innerText;
      const distance = parseFloat(row.cells[1].innerText);
      const index = recordedData.findIndex(
        (record) =>
          record.timestamp === timestamp && record.distance === distance
      );
      if (index !== -1) {
        recordedData.splice(index, 1);
      }
      row.parentNode.removeChild(row);
    });
    alert("Selected records deleted.");
  }
}

function logout() {
  window.location.href = "/"; // Redirect to homepage or login page
}

// Theme toggle functionality
document.getElementById("theme-toggle").onclick = function () {
  const currentTheme = document.body.getAttribute("data-theme");
  document.body.setAttribute(
    "data-theme",
    currentTheme === "dark" ? "" : "dark"
  );
  this.innerText =
    currentTheme === "dark" ? "Switch to Dark Mode" : "Switch to Light Mode";
};

// DFPlayer functions
function updateSleepUI(isSleeping) {
  const toggleBtn = document.getElementById("toggleSleep");
  const statusDiv = document.getElementById("statusDiv");

  toggleBtn.textContent = isSleeping ? "Wake DFPlayer" : "Sleep DFPlayer";
  toggleBtn.className = isSleeping ? "sleep-btn-active" : "sleep-btn-inactive";
  statusDiv.innerHTML = `DFPlayer Status: ${isSleeping ? "Sleeping" : "Awake"}`;
}

async function fetchSleepStatus() {
  try {
    const response = await fetch("/sleep_status");
    if (!response.ok) {
      throw new Error("Failed to fetch sleep status");
    }
    const data = await response.json();
    updateSleepUI(data.sleeping);
  } catch (error) {
    console.error("Error fetching DFPlayer sleep status:", error);
    document.getElementById("statusDiv").innerHTML = "DFPlayer Status: Error";
  }
}

async function toggleSleep() {
  try {
    const response = await fetch("/toggle_sleep");
    if (!response.ok) {
      throw new Error("Failed to toggle sleep mode");
    }
    await fetchSleepStatus(); // Fetch the updated status
  } catch (error) {
    console.error("Error toggling DFPlayer sleep mode:", error);
    alert("Failed to toggle DFPlayer sleep mode");
  }
}
