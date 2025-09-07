// Automatic Theme Detection and Toggle
const themeToggle = document.getElementById("theme-toggle");
let darkMode =
  window.matchMedia &&
  window.matchMedia("(prefers-color-scheme: dark)").matches;
document.body.setAttribute("data-theme", darkMode ? "dark" : "light");
themeToggle.innerText = darkMode
  ? "Switch to Light Mode"
  : "Switch to Dark Mode";

// Listener for theme preference changes
window
  .matchMedia("(prefers-color-scheme: dark)")
  .addEventListener("change", (event) => {
    darkMode = event.matches;
    document.body.setAttribute("data-theme", darkMode ? "dark" : "light");
    themeToggle.innerText = darkMode
      ? "Switch to Light Mode"
      : "Switch to Dark Mode";
  });

// Toggle theme manually when button is clicked
themeToggle.addEventListener("click", () => {
  darkMode = !darkMode;
  document.body.setAttribute("data-theme", darkMode ? "dark" : "light");
  themeToggle.innerText = darkMode
    ? "Switch to Light Mode"
    : "Switch to Dark Mode";
});

// Highcharts Configuration for Distance Monitoring with cm and feet
var chartT = new Highcharts.Chart({
  chart: { renderTo: "chart-distance" },
  title: { text: "Distance Monitoring" },
  series: [
    { name: "Distance (cm)", yAxis: 0, data: [], color: "#82a4eb" },
    { name: "Distance (Feet)", yAxis: 1, data: [], color: "#7cb5ec" },
  ],
  plotOptions: {
    line: {
      animation: false,
      dataLabels: {
        enabled: true,
        format: "{point.y:.2f}", // Format to exactly 2 decimal places
      },
    },
  },
  xAxis: { type: "datetime", dateTimeLabelFormats: { second: "%H:%M:%S" } },
  yAxis: [
    {
      // Primary axis (cm)
      title: { text: "Distance (cm)", style: { color: "#82a4eb" } },
      gridLineColor: "#f0f0f0",
      labels: { format: "{value:.2f}", style: { color: "#82a4eb" } },
    },
    {
      // Secondary axis (Feet)
      title: { text: "Distance (Feet)", style: { color: "#7cb5ec" } },
      opposite: true,
      gridLineColor: "#f0f0f0",
      labels: { format: "{value:.2f}", style: { color: "#7cb5ec" } },
    },
  ],
  legend: { enabled: true },
  credits: { enabled: false },
});

// Function to update LED indicators
function updateLEDs(waterLevelFeet, distanceCm) {
  // Reset all LEDs
  document.getElementById("led-orange").className = "led";
  document.getElementById("led-green").className = "led";
  document.getElementById("led-yellow").className = "led";
  document.getElementById("led-red").className = "led";

  // New threshold logic
  if (distanceCm >= 20) {
    document.getElementById("led-green").className = "led green"; // GREEN (≥20cm)
    return "green";
  } else if (distanceCm >= 19) {
    document.getElementById("led-orange").className = "led orange"; // ORANGE (19cm)
    return "orange";
  } else if (distanceCm >= 10) {
    document.getElementById("led-yellow").className = "led yellow"; // YELLOW (10-18cm)
    return "yellow";
  } else {
    document.getElementById("led-red").className = "led red"; // RED (≤9cm)
    return "red";
  }
}

// Function to update the water level visualization
function updateWaterLevelVisual(waterLevelFeet) {
  const visualElement = document.getElementById("water-level");
  const waterLevelDisplay = document.getElementById("current-water-level");

  if (!visualElement) return;

  // Max height is 6ft, convert to percentage of the container
  const maxHeight = 6.0;
  // Ensure water level is between 0 and max height
  const clampedLevel = Math.max(0, Math.min(maxHeight, waterLevelFeet));
  const fillPercentage = (clampedLevel / maxHeight) * 100;

  // Update the water level visual height
  visualElement.style.height = `${fillPercentage}%`;

  // Update the water level text display
  if (waterLevelDisplay) {
    waterLevelDisplay.textContent = `${waterLevelFeet.toFixed(2)} ft`;
  }

  // Always use the same color
  visualElement.style.backgroundColor = "rgba(33, 150, 243, 0.7)";
}

// Function to show alert popup for dangerous conditions
function showAlertIfNeeded(waterLevelFeet, ledStatus) {
  const alertPopup = document.getElementById("alert-popup");
  if (ledStatus === "red" || ledStatus === "yellow") {
    // Add conditions as needed
    alertPopup.textContent = `Alert: Water level critical (${waterLevelFeet.toFixed(
      2
    )} ft)`;
    alertPopup.classList.add("show");
    setTimeout(() => alertPopup.classList.remove("show"), 10000);
  }
}

// Function to calculate feet using custom formula
function calculateCustomFeet(distanceCm) {
  return parseFloat(((-5 / 15) * distanceCm + 20 / 3).toFixed(2)); // Linear interpolation
}

// Simulate data for testing (if needed)
let testMode = true; // Set to false when connecting to actual ESP32 sensor
let testWaterLevel = 4.8;
let testDirection = 0.05;

// Data fetching function that uses the cm readings from the sensor
function updateData() {
  if (testMode) {
    // For testing - simulate precise water level changes
    testWaterLevel += testDirection;
    
    // Boundary checks (6ft max, 0.5ft min)
    if (testWaterLevel > 6.0) testDirection = -0.05;
    if (testWaterLevel < 0.5) testDirection = 0.05;

    const x = new Date().getTime();
    
    // Simulate distance sensor readings with exact thresholds
    const distanceCm = Math.round((150 - testWaterLevel * 25)); // Exact cm values
    
    // Calculate feet using your custom formula
    const waterLevelFeet = calculateCustomFeet(distanceCm);

    // Update chart
    chartT.series[0].addPoint(
      [x, distanceCm],
      false,
      chartT.series[0].data.length > 40
    );
    chartT.series[1].addPoint(
      [x, waterLevelFeet],
      true,
      chartT.series[1].data.length > 40
    );

    // Update visualizations
    updateWaterLevelVisual(waterLevelFeet);
    const ledStatus = updateLEDs(waterLevelFeet, distanceCm);
    showAlertIfNeeded(waterLevelFeet, ledStatus);

    // Debug output (visible in browser console)
    console.log(`Distance: ${distanceCm}cm | ${waterLevelFeet.toFixed(2)}ft | LED: ${ledStatus}`);
    
    return;
  }

  // Real sensor mode (unchanged)
  fetch("/distance")
    .then((response) => {
      if (!response.ok) throw new Error("Network error");
      return response.json();
    })
    .then((data) => {
      if (!data.status) {
        console.log("Sensor offline");
        return;
      }

      const x = new Date().getTime();
      const distanceCm = parseFloat(data.distance) || 0;
      
      if (distanceCm === 0) return; // Ignore errors

      const waterLevelFeet = calculateCustomFeet(distanceCm);

      chartT.series[0].addPoint(
        [x, distanceCm],
        false,
        chartT.series[0].data.length > 40
      );
      chartT.series[1].addPoint(
        [x, waterLevelFeet],
        true,
        chartT.series[1].data.length > 40
      );

      updateWaterLevelVisual(waterLevelFeet);
      const ledStatus = updateLEDs(waterLevelFeet, distanceCm);
      showAlertIfNeeded(waterLevelFeet, ledStatus);
    })
    .catch((error) => {
      console.error("Fetch error:", error);
    });
}

// Update data every 3 seconds
setInterval(updateData, 3000);

// Initialize with first update immediately
updateData();