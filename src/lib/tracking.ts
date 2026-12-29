export interface DriverGpsPoint {
  lat: number;
  lng: number;
  heading?: number | null;
  updatedAt: string;
  driverName?: string;
}

// Default Sri Laxmi Rice Mill origin pin in Hyderabad (Begumpet / Secunderabad belt)
export const DEFAULT_MILL_COORDS = {
  lat: 17.4435,
  lng: 78.4691,
  label: 'Sri Laxmi Rice Mill (Dispatch Hub)',
};

export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * 10) / 10;
}

export function estimateTempoEtaMinutes(distanceKm: number): number {
  // Average Hyderabad tempo speed in traffic ~22 km/h + 4 min loading/gate buffer
  if (distanceKm <= 0.1) return 1;
  return Math.max(4, Math.round((distanceKm / 22) * 60 + 4));
}

export function driverGpsSessionKey(orderId: string): string {
  return `driver_gps:${orderId}`;
}
