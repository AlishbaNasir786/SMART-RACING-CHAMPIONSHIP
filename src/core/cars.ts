/** Real 2024 chassis identities; performance values are balanced game tunings,
 * not manufacturer specifications. Fuel and nitro rules remain shared. */
export const CAR_PROFILES = [
  { id: 'ferrari-sf24', team: 'Scuderia Ferrari', model: 'SF-24', shortName: 'Ferrari', color: '#ef3340', secondary: '#ffdc45', speed: 89, acceleration: 13, difficultyPenalty: 0.09 },
  { id: 'mclaren-mcl38', team: 'McLaren', model: 'MCL38', shortName: 'McLaren', color: '#ff8700', secondary: '#51d8ef', speed: 85, acceleration: 16, difficultyPenalty: 0.055 },
  { id: 'redbull-rb20', team: 'Oracle Red Bull Racing', model: 'RB20', shortName: 'Red Bull', color: '#3671c6', secondary: '#ffdc00', speed: 87, acceleration: 14.5, difficultyPenalty: 0.07 },
] as const;

export type CarId = typeof CAR_PROFILES[number]['id'];
export type CarProfile = typeof CAR_PROFILES[number];
export const DEFAULT_CAR_ID: CarId = 'ferrari-sf24';

export function getCarProfile(id: string): CarProfile {
  const car = CAR_PROFILES.find(profile => profile.id === id);
  if (!car) throw new Error('Select an available car.');
  return car;
}
