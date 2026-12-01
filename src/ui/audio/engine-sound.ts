/** Map the displayed powertrain RPM into a restrained exhaust pitch range. */
export function engineSound(rpm: number, racing: boolean) {
  if (!racing) return { rate: 0.65, level: 0.22, lowpass: 1800 };
  const safeRpm = Number.isFinite(rpm) ? rpm : 3500;
  const revs = Math.max(0, Math.min(1, (safeRpm - 3500) / 11000));
  return {
    rate: Math.max(0.65, Math.min(2.1, safeRpm / 7200)),
    level: 0.30 + revs * 0.16,
    lowpass: 2300 + revs * 2400,
  };
}
