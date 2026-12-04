// Resolve a public asset against the deployment base path. GitHub Pages serves
// the PWA from /OmniRID-Universal-Drone-ID/, so root-relative URLs would 404.
export function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`
}

export const appName = 'OmniRID'
export const appVersion = 'v0.3'
export const appDescription = 'Universal ASTM F3411-22a Open DroneID transmitter for ESP32 with WiFi Beacon, BLE, MAVLink, MSP, NMEA and secure OTA support.'
export const appTagline = 'Remote ID'
export const appProject = 'OmniRID-Universal-Drone-ID'
export const appRepoUrl = 'https://github.com/VOLTEKOVER/OmniRID-Universal-Drone-ID'
export const appInstallerUrl = 'https://github.com/VOLTEKOVER/OmniRID-Universal-Drone-ID/releases'
export const appSoftwareStatusUrl = 'https://github.com/VOLTEKOVER/OmniRID-Universal-Drone-ID/blob/omnirid-webapp-pwa/TASKS.md'

export const espDefaultIp = '192.168.4.1'
export const espWifiSsid = 'ESP-RID'
export const dashboardUrl = `http://${espDefaultIp}`
