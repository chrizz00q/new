#include <WiFi.h>
#include <WebServer.h>
#include <SPIFFS.h>
#include <WiFiManager.h>
#include <ESPmDNS.h>
#include <HardwareSerial.h>
#include <DFRobotDFPlayerMini.h>
#include <ArduinoJson.h>

// Pin Definitions for ESP32
#define ECHO_PIN 25  
#define TRIG_PIN 4   
#define LED_GREEN 12
#define LED_ORANGE 13  // New orange LED
#define LED_YELLOW 14
#define LED_RED 15

// DFPlayer pins
#define MP3_RX 27
#define MP3_TX 26

// Sound file definitions
#define STARTUP_SOUND 1
#define WIFI_FAIL_SOUND 2
#define WIFI_SUCCESS_SOUND 3
#define WARNING_SOUND 4
#define DANGER_SOUND 5

// Zone thresholds (matches JavaScript)
#define NOTICE_THRESHOLD_CM 15
#define WARNING_THRESHOLD_CM 10
#define DANGER_THRESHOLD_CM 5

const long interval = 1000;
bool sensorActive = false;
bool dfPlayerSleep = false;

WebServer server(80);
HardwareSerial dfPlayerSerial(2);
DFRobotDFPlayerMini player;

enum Zone { SAFE, NOTICE, WARNING, DANGER };
Zone currentZone = SAFE;

void setup() {
  Serial.begin(115200);
  
  // Initialize pins
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(LED_RED, OUTPUT);
  pinMode(LED_YELLOW, OUTPUT);
  pinMode(LED_ORANGE, OUTPUT);
  pinMode(LED_GREEN, OUTPUT);
  
  // Initialize all LEDs to OFF
  digitalWrite(LED_RED, LOW);
  digitalWrite(LED_YELLOW, LOW);
  digitalWrite(LED_ORANGE, LOW);
  digitalWrite(LED_GREEN, LOW);

  // Initialize DFPlayer
  dfPlayerSerial.begin(9600, SERIAL_8N1, MP3_RX, MP3_TX);
  Serial.println("Initializing DFPlayer...");
  
  if (!player.begin(dfPlayerSerial)) {
    Serial.println("Unable to begin DFPlayer Mini!");
    delay(3000);
  } else {
    Serial.println("DFPlayer Mini online.");
    player.setTimeOut(500);
    player.volume(10);
    player.EQ(DFPLAYER_EQ_NORMAL);
    player.outputDevice(DFPLAYER_DEVICE_SD);
  }

  // Initialize SPIFFS
  if (!SPIFFS.begin(true)) {
    Serial.println("Failed to mount file system");
    return;
  }

  // WiFi Manager setup
  WiFiManager wifiManager;
  wifiManager.setAPCallback([](WiFiManager *myWiFiManager) {
    Serial.println("Entered AP mode");
    delay(1000);
    player.play(WIFI_FAIL_SOUND);
    delay(2000);
  });

  if (!wifiManager.autoConnect("ESP32_FloodMonitor")) {
    Serial.println("Failed to connect");
    player.play(WIFI_FAIL_SOUND);
    delay(2000);
  }

  Serial.println("Connected to Wi-Fi");
  Serial.print("IP Address: ");
  Serial.println(WiFi.localIP());
  
  player.play(WIFI_SUCCESS_SOUND);
  delay(1500);

  // MDNS setup
  if (!MDNS.begin("flood-monitoring")) {
    Serial.println("Error starting mDNS");
  }

  // Server setup
  server.on("/", handleIndex);
  server.on("/distance", handleDistance);
  server.on("/admin.html", handleAdmin);
  server.on("/toggle_sensor", handleToggleSensor);
  server.on("/sensor_status", handleSensorStatus);
  server.on("/toggle_sleep", handleToggleSleepMode);
  server.on("/sleep_status", handleSleepStatus);
  
  server.serveStatic("/", SPIFFS, "/");
  server.onNotFound([]() {
    String path = server.uri();
    if (path.endsWith("/")) path += "index.html";
    
    if (SPIFFS.exists(path)) {
      File file = SPIFFS.open(path, "r");
      if (file) {
        String contentType = "text/plain";
        if (path.endsWith(".html")) contentType = "text/html";
        else if (path.endsWith(".css")) contentType = "text/css";
        else if (path.endsWith(".js")) contentType = "application/javascript";
        
        server.streamFile(file, contentType);
        file.close();
        return;
      }
    }
    
    server.send(404, "text/plain", "File Not Found");
  });
  
  server.begin();
  
  // Play startup sound
  delay(1000);
  player.play(STARTUP_SOUND);
}

void loop() {
  static unsigned long previousMillis = 0;
  unsigned long currentMillis = millis();

  server.handleClient();
  
  if (player.available()) {
    printDetail(player.readType(), player.read());
  }

  if (sensorActive && !dfPlayerSleep && (currentMillis - previousMillis >= interval)) {
    previousMillis = currentMillis;
    int distanceCm = readDistance();
    
    Serial.print("Distance: ");
    Serial.print(distanceCm);
    Serial.println(" cm");
    
    Zone zone = determineZone(distanceCm);
    handleZone(zone);
  }
}

int readDistance() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  
  int duration = pulseIn(ECHO_PIN, HIGH);
  int distanceCm = duration * 0.0343 / 2;
  
  return distanceCm;
}

Zone determineZone(int distanceCm) {
  if (distanceCm <= DANGER_THRESHOLD_CM) return DANGER;
  if (distanceCm <= WARNING_THRESHOLD_CM) return WARNING;
  if (distanceCm <= NOTICE_THRESHOLD_CM) return NOTICE;
  return SAFE;
}

void handleZone(Zone zone) {
  // Turn off all LEDs first
  digitalWrite(LED_RED, LOW);
  digitalWrite(LED_YELLOW, LOW);
  digitalWrite(LED_ORANGE, LOW);
  digitalWrite(LED_GREEN, LOW);

  if (zone != currentZone && sensorActive && !dfPlayerSleep) {
    currentZone = zone;
    
    if (zone == WARNING) {
      player.play(WARNING_SOUND);
      Serial.println("Playing warning sound");
    } else if (zone == DANGER) {
      player.play(DANGER_SOUND);
      Serial.println("Playing danger sound");
    }
  }

  if (sensorActive) {
    switch (zone) {
      case SAFE:
        digitalWrite(LED_GREEN, HIGH);
        break;
      case NOTICE:
        digitalWrite(LED_ORANGE, HIGH);
        break;
      case WARNING:
        digitalWrite(LED_ORANGE, HIGH);
        digitalWrite(LED_YELLOW, HIGH);
        break;
      case DANGER:
        digitalWrite(LED_YELLOW, HIGH);
        digitalWrite(LED_RED, HIGH);
        break;
    }
  }
}

void handleIndex() {
  File file = SPIFFS.open("/index.html", "r");
  if (!file) {
    server.send(404, "text/plain", "File Not Found");
    return;
  }
  server.streamFile(file, "text/html");
  file.close();
}

void handleDistance() {
  if (!sensorActive) {
    server.send(200, "application/json", "{\"error\": \"Sensor is off\", \"status\": false}");
    return;
  }
  
  int distanceCm = readDistance();
  Zone zone = determineZone(distanceCm);

  String ledStatus;
  String message = "";
  
  switch (zone) {
    case SAFE: ledStatus = "green"; break;
    case NOTICE: ledStatus = "orange"; message = "Notice: Object detected"; break;
    case WARNING: ledStatus = "yellow"; message = "Warning: Object in warning zone!"; break;
    case DANGER: ledStatus = "red"; message = "DANGER: Object too close!"; break;
  }
  
  String jsonResponse = String("{\"distance\":") + distanceCm +
                       String(", \"unit\": \"cm\"") +
                       String(", \"led\": \"") + ledStatus + 
                       String("\", \"message\": \"") + message + 
                       String("\", \"status\": true}");
  server.send(200, "application/json", jsonResponse);
}

void handleAdmin() {
  File file = SPIFFS.open("/admin.html", "r");
  if (!file) {
    server.send(404, "text/plain", "File Not Found");
    return;
  }
  server.streamFile(file, "text/html");
  file.close();
}

void handleToggleSensor() {
  sensorActive = !sensorActive;
  
  if (!sensorActive) {
    digitalWrite(LED_RED, LOW);
    digitalWrite(LED_YELLOW, LOW);
    digitalWrite(LED_ORANGE, LOW);
    digitalWrite(LED_GREEN, LOW);
    currentZone = SAFE;
  }
  
  server.send(200, "text/plain", sensorActive ? "Sensor activated" : "Sensor deactivated");
}

void handleToggleSleepMode() {
  dfPlayerSleep = !dfPlayerSleep;
  
  if (dfPlayerSleep) {
    player.sleep();
    Serial.println("DFPlayer entered sleep mode");
  } else {
    player.reset();
    delay(100);
    player.volume(30);
    player.EQ(DFPLAYER_EQ_NORMAL);
    player.outputDevice(DFPLAYER_DEVICE_SD);
    Serial.println("DFPlayer woke up from sleep mode");
  }
  
  server.send(200, "text/plain", dfPlayerSleep ? "DFPlayer sleeping" : "DFPlayer awake");
}

void handleSleepStatus() {
  String jsonResponse = String("{\"sleeping\":") + (dfPlayerSleep ? "true" : "false") + String("}");
  server.send(200, "application/json", jsonResponse);
}

void handleSensorStatus() {
  String jsonResponse = String("{\"status\":") + (sensorActive ? "true" : "false") + String("}");
  server.send(200, "application/json", jsonResponse);
}

void printDetail(uint8_t type, int value) {
  switch (type) {
    case TimeOut:
      Serial.println(F("Time Out!"));
      break;
    case DFPlayerPlayFinished:
      Serial.print(F("Number:"));
      Serial.print(value);
      Serial.println(F(" Play Finished!"));
      break;
    case DFPlayerError:
      Serial.print(F("DFPlayerError:"));
      switch (value) {
        case Busy:
          Serial.println(F("Card not found"));
          break;
        case Sleeping:
          Serial.println(F("Sleeping"));
          break;
        default:
          break;
      }
      break;
    default:
      break;
  }
}