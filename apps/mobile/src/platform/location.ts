import * as Location from 'expo-location';

import { LOCATION_TIMEOUT_MS } from '@/core/constants';
import type { Position } from '@/core/workdays';

/**
 * Where the phone is right now, asked once (never tracked in the background). Returns null
 * rather than failing if permission was refused or no fix arrives in time: clocking in or out
 * must never wait on GPS.
 */
export async function currentPosition(): Promise<Position> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return null;

    const giveUp = new Promise<null>((resolve) => setTimeout(() => resolve(null), LOCATION_TIMEOUT_MS));
    const fix = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), giveUp]);
    const found = fix ?? (await Location.getLastKnownPositionAsync());
    return found ? { lat: found.coords.latitude, lng: found.coords.longitude } : null;
  } catch {
    return null;
  }
}
