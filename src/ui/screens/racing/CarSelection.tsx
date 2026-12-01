import { useState, type CSSProperties } from 'react';
import { CAR_PROFILES, DEFAULT_CAR_ID, getCarProfile, type CarId } from '../../../core/cars';
import { CarModelViewer } from '../../components/racing/CarModelViewer';
import '../../styles/garage.css';

const presentation = {
  'ferrari-sf24': { image: 'ferrari', number: '16', country: 'MARANELLO / ITALY', title: 'Unleash the red.', role: 'STRAIGHT-LINE ATTACK', description: 'Late on the brakes. First down the straight. Trade a little corner speed for the most aggressive top end on the grid.', strength: 'Highest base speed', tradeoff: 'More speed lost on difficult roads' },
  'mclaren-mcl38': { image: 'mclaren', number: '04', country: 'WOKING / UNITED KINGDOM', title: 'Chase the apex.', role: 'PRECISION & RESPONSE', description: 'Papaya with a purpose. Explosive acceleration and confident road holding turn technical sectors into your hunting ground.', strength: 'Fastest acceleration and best stability', tradeoff: 'Lower straight-line base speed' },
  'redbull-rb20': { image: 'red-bull', number: '01', country: 'MILTON KEYNES / UNITED KINGDOM', title: 'Find your wings.', role: 'ALL-ROUND PERFORMANCE', description: 'A composed contender. Strong pace, responsive acceleration and predictable handling for a complete lap, every lap.', strength: 'Balanced speed and stability', tradeoff: 'Specialists lead in their strongest sectors' },
} as const;

export function CarSelection({ initialCarId = DEFAULT_CAR_ID, mode, onConfirm, active = true }: { initialCarId?: CarId; mode: 'quick' | 'championship'; onConfirm: (id: CarId) => void; active?: boolean }) {
  const [selected, setSelected] = useState<CarId>(initialCarId);
  const selectCar = (id: CarId) => setSelected(id);
  const car = getCarProfile(selected);
  const visual = presentation[selected];
  const index = CAR_PROFILES.findIndex(profile => profile.id === selected);
  const change = (offset: number) => selectCar(CAR_PROFILES[(index + offset + CAR_PROFILES.length) % CAR_PROFILES.length].id);
  return <section className="garage" hidden={!active} inert={!active} style={{ '--team-color': car.color, '--team-secondary': car.secondary } as CSSProperties} aria-labelledby="garage-title">
    <header className="garage-heading">
      <div><p className="eyebrow">THE PADDOCK / 2024 COLLECTION</p><h1 id="garage-title">Choose your <em>machine.</em></h1></div>
      <ol className="garage-steps" aria-label="Race preparation"><li aria-current="step"><span>01</span> Car selection</li><li><span>02</span> Race setup</li><li><span>03</span> Lights out</li></ol>
    </header>

    <div className="garage-showcase">
      <div className="garage-grid" aria-hidden="true" />
      <div className="garage-status"><span className="garage-status-light" /> GARAGE ONLINE <span>2024 / FORMULA COLLECTION</span></div>
      {CAR_PROFILES.map(({ id }) => <CarModelViewer key={id} carId={id} active={active && selected === id} />)}
      <div className="garage-copy" aria-live="polite" aria-atomic="true">
        <p className="garage-origin">{visual.country}</p><p className="garage-team">{car.team}</p>
        <h2>{car.model}<span>2024 CHALLENGER</span></h2><p className="garage-tagline">{visual.title}</p>
        <span className="garage-role">{visual.role}</span>
      </div>
      <div className="garage-hero-bottom"><span>CAR {String(index + 1).padStart(2, '0')} <span className="garage-muted">/ 03</span></span><span className="garage-hero-caption">REAL CHASSIS. YOUR RACING STORY.</span><div className="garage-arrows"><button aria-label="Previous car" onClick={() => change(-1)}>←</button><button aria-label="Next car" onClick={() => change(1)}>→</button></div></div>
    </div>

    <div className="garage-bottom">
      <div className="garage-roster" role="group" aria-label="Choose a Formula 1 car">{CAR_PROFILES.map((profile, i) => {
        const details = presentation[profile.id];
        return <button key={profile.id} className={`garage-car-card ${selected === profile.id ? 'is-selected' : ''}`} aria-pressed={selected === profile.id} aria-label={`Select ${profile.shortName} ${profile.model}`} onClick={() => selectCar(profile.id)} style={{ '--card-color': profile.color } as CSSProperties}>
          <span className="garage-card-top"><span>0{i + 1} / {profile.shortName.toUpperCase()}</span><span className="garage-card-check" aria-hidden="true">{selected === profile.id ? '✓' : '↗'}</span></span>
          <span className="garage-card-number" aria-hidden="true">{details.number}</span>
          <img src={`/cars/${details.image === 'red-bull' ? 'red-bull-racing' : details.image}.png`} alt="" width="465" height="138" />
          <span className="garage-card-name">{profile.model}<small>{selected === profile.id ? 'SELECTED' : 'VIEW CAR'}</small></span>
        </button>;
      })}</div>
      <aside className="garage-telemetry" aria-labelledby="garage-stats-title">
        <div className="garage-telemetry-heading"><h3 id="garage-stats-title">Performance profile</h3><span>SIMULATION</span></div>
        <div className="garage-stat"><div><span>Base speed</span><strong>{Math.round(car.speed * 3.6)} <small>km/h</small></strong></div><meter min="0" max="340" value={car.speed * 3.6} aria-label="Base speed" /></div>
        <div className="garage-stat"><div><span>Acceleration</span><strong>{car.acceleration} <small>m/s²</small></strong></div><meter min="0" max="18" value={car.acceleration} aria-label="Acceleration" /></div>
        <div className="garage-stat"><div><span>Stability</span><strong>{Math.round(100 / (1 + car.difficultyPenalty * 4))}<small> / 100</small></strong></div><meter min="0" max="100" value={100 / (1 + car.difficultyPenalty * 4)} aria-label="Stability" /></div>
        <p className="garage-stat-note">Stability = speed retained on a difficulty-5 road. Ratings are game tuning, not official F1 specifications.</p>
        <div className="garage-resources"><span>FUEL <strong>100</strong></span><span>NITRO <strong>3 MAX</strong></span><span>BOOST <strong>1.5×</strong></span></div>
      </aside>
    </div>
    <div className="garage-launch">
      <div><p className="eyebrow">{visual.role}</p><h3>{car.shortName} {car.model}</h3><p>{visual.description}</p><p className="garage-tradeoff"><strong>{visual.strength}.</strong> {visual.tradeoff}.</p></div>
      <button className="garage-confirm" onClick={() => onConfirm(selected)}><span><small>{mode === 'championship' ? 'CHAMPIONSHIP' : 'QUICK RACE'} / CAR CONFIRMED</small>Continue to race setup</span><span aria-hidden="true">↗</span></button>
    </div>
    <p className="garage-credits">2024 car imagery: Formula 1 / respective teams; RB20 launch: Red Bull Content Pool. <a href="/cars/CREDITS.md" target="_blank" rel="noreferrer">Image credits</a></p>
  </section>;
}
