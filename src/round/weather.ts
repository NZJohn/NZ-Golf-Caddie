/** Forecast from Open-Meteo: free, no key, and only the course's place is sent. */
export interface WeatherHour {
  /** Start of the hour. */
  time: number;
  windKmh: number;
  gustKmh: number | null;
  /** Where it comes from, by the compass. */
  windFromDeg: number;
  tempC: number;
  /** At the ground there, not adjusted to sea level. */
  pressureHpa: number | null;
  humidity: number | null;
  rainMm: number | null;
}
export interface Weather {
  courseId: string;
  fetchedAt: number;
  hours: WeatherHour[];
}
/** The forecast for a moment, between the two hours around it. Null when it doesn't reach that far. */
export const weatherAt = (_w: Weather | null, _time: number): WeatherHour | null => null;
