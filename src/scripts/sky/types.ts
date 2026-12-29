export type Body = { altitudeDeg: number; azimuthDeg: number };
export type Moon = Body & { illuminatedFraction: number; brightLimbAngleRad: number };
export type Weather = { cloud: number; storm: number; rain: number; snow: number; hail: number }; // each 0..1
export type SkyState = { sun: Body; moon: Moon; weather: Weather; dayFraction: number; ink: 'light' | 'dark' };
export type Place = { latitudeDeg: number; longitudeDeg: number };
export const screenX = (azimuthDeg: number) => 0.5 + ((azimuthDeg - 180) / 70) * 0.46;
export const screenY = (altitudeDeg: number) => altitudeDeg / 45;
