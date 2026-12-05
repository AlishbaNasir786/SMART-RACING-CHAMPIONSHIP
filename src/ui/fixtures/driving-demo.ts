/** Recorded Python snapshots for UI playback tests, never a game simulator. */
import recording from '../../data/race-recording.json';
import type { CarId } from '../../core/cars';
import type { RaceDriver, RaceViewState } from '../adapters/race-view';
export function createDrivingDemo(options?: {laps?: number;initialNitro?:number;eventsEnabled?:boolean;carId?:CarId}): RaceDriver {
 void options; let cursor = 0;
 return {kind:'demo',getState:()=>structuredClone(([...recording].reverse().find(frame=>frame.seconds<=cursor) ?? recording[0]).state) as unknown as RaceViewState,
 start(){if(cursor===0)cursor=.001;},step(seconds){cursor+=seconds;},restart(){cursor=0;}};
}
