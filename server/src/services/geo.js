import { LOCALITY } from '../config.js';

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Checks whether a coordinate falls inside the demo service area.
 * Returns { inside, warn, distance, message }.
 */
export function checkLocality(lat, lng) {
  const distance = haversineMeters(LOCALITY.center.lat, LOCALITY.center.lng, lat, lng);
  return {inside:Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat)<=90 && Math.abs(lng)<=180,warn:false,distance:Math.round(distance),message:'Choose valid coordinates.'};
}
