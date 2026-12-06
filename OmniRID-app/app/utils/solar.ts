/**
 * Solar position and daylight helpers used by the dashboard weather panel.
 *
 * The NOAA solar calculator is accurate to a fraction of a degree for the
 * purpose of assessing light quality and shadow length. Results are advisory:
 * terrain, buildings and vegetation can shade the launch site long before the
 * geometric sunrise or after sunset.
 */

const RAD = Math.PI / 180
const DEG = 180 / Math.PI

export interface SolarPosition {
  /** Solar elevation above the horizon, in degrees. Negative means night. */
  elevation: number
  /** Solar azimuth clockwise from true north, in degrees. */
  azimuth: number
}

export interface SunTimes {
  /** Sunrise in the browser timezone, or null during polar day/night. */
  sunrise: Date | null
  sunset: Date | null
  solarNoon: Date
  /** Daylight duration in minutes, or null during polar day/night. */
  daylightMinutes: number | null
}

const dayOfYear = (date: Date): number => {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0)
  return Math.floor((date.getTime() - start) / 86_400_000)
}

const solarParameters = (date: Date): { declination: number, equationOfTime: number } => {
  const gamma = (2 * Math.PI / 365) * (dayOfYear(date) - 1 + (date.getUTCHours() - 12) / 24)
  const equationOfTime = 229.18 * (
    0.000075
    + 0.001868 * Math.cos(gamma)
    - 0.032077 * Math.sin(gamma)
    - 0.014615 * Math.cos(2 * gamma)
    - 0.040849 * Math.sin(2 * gamma)
  )
  const declination = 0.006918
    - 0.399912 * Math.cos(gamma)
    + 0.070257 * Math.sin(gamma)
    - 0.006758 * Math.cos(2 * gamma)
    + 0.000907 * Math.sin(2 * gamma)
    - 0.002697 * Math.cos(3 * gamma)
    + 0.00148 * Math.sin(3 * gamma)
  return { declination, equationOfTime }
}

export const solarPosition = (date: Date, lat: number, lng: number): SolarPosition => {
  const { declination, equationOfTime } = solarParameters(date)
  const minutesUtc = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60
  const trueSolarTime = (minutesUtc + equationOfTime + 4 * lng + 1440) % 1440
  const hourAngle = (trueSolarTime / 4 - 180) * RAD
  const latitude = lat * RAD
  const cosZenith = Math.sin(latitude) * Math.sin(declination)
    + Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle)
  const zenith = Math.acos(Math.min(1, Math.max(-1, cosZenith)))
  const azimuth = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(latitude) - Math.tan(declination) * Math.cos(latitude)
  ) * DEG + 180

  return {
    elevation: 90 - zenith * DEG,
    azimuth: (azimuth + 360) % 360
  }
}

const minutesToDate = (date: Date, minutes: number): Date => {
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  return new Date(midnight + minutes * 60_000)
}

export const sunTimes = (date: Date, lat: number, lng: number): SunTimes => {
  const { declination, equationOfTime } = solarParameters(date)
  const latitude = lat * RAD
  const noonMinutes = 720 - 4 * lng - equationOfTime
  const solarNoon = minutesToDate(date, noonMinutes)

  const zenith = 90.833 * RAD
  const cosHourAngle = Math.cos(zenith) / (Math.cos(latitude) * Math.cos(declination))
    - Math.tan(latitude) * Math.tan(declination)

  if (cosHourAngle < -1 || cosHourAngle > 1) {
    return { sunrise: null, sunset: null, solarNoon, daylightMinutes: null }
  }

  const hourAngle = Math.acos(cosHourAngle) * DEG
  const sunriseMinutes = 720 - 4 * (lng + hourAngle) - equationOfTime
  const sunsetMinutes = 720 - 4 * (lng - hourAngle) - equationOfTime

  return {
    sunrise: minutesToDate(date, sunriseMinutes),
    sunset: minutesToDate(date, sunsetMinutes),
    solarNoon,
    daylightMinutes: sunsetMinutes - sunriseMinutes
  }
}

export interface ShadowInfo {
  /** Shadow length for a 1 m tall object. */
  lengthRatio: number | null
  /** Shadow points away from the Sun, clockwise from true north. */
  direction: number | null
  label: string
}

export const shadowInfo = (position: SolarPosition): ShadowInfo => {
  if (position.elevation <= 0.5) {
    return { lengthRatio: null, direction: null, label: 'Sun below the horizon' }
  }
  if (position.elevation < 3) {
    return { lengthRatio: 1 / Math.tan(3 * RAD), direction: (position.azimuth + 180) % 360, label: 'Very long shadows' }
  }
  const ratio = 1 / Math.tan(position.elevation * RAD)
  const direction = (position.azimuth + 180) % 360
  let label = 'Short shadows'
  if (ratio >= 4) label = 'Very long shadows'
  else if (ratio >= 2) label = 'Long shadows'
  else if (ratio >= 0.75) label = 'Moderate shadows'
  return { lengthRatio: ratio, direction, label }
}

export const compassPoint = (azimuth: number): string => {
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  return points[Math.round((azimuth % 360) / 45) % 8] ?? 'N'
}

export const formatClock = (date: Date | null): string => {
  if (!date) return '—'
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

export const lightQuality = (elevation: number): { label: string, tone: 'good' | 'warning' | 'info' | 'night' } => {
  if (elevation <= 0) return { label: 'Night', tone: 'night' }
  if (elevation < 10) return { label: 'Low Sun · long shadows', tone: 'warning' }
  if (elevation < 20) return { label: 'Golden hour', tone: 'info' }
  if (elevation > 65) return { label: 'High Sun · flat light', tone: 'info' }
  return { label: 'Good daylight', tone: 'good' }
}
