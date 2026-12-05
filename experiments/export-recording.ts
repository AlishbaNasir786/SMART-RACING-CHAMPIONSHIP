import {readFileSync,writeFileSync} from 'node:fs';
import {PythonRaceEngine} from '../src/adapters/python-race';
import {LiveEngineDriver} from '../src/adapters/live-driver';
import type { RaceReply } from '../src/shared/race-contracts';
import bootstrap from '../src/data/bootstrap.json';
const raw=JSON.parse(readFileSync('experiments/results/ui-recording-raw.json','utf8'));
const track=bootstrap.circuits.find(c=>c.id==='circuit-route-divide')!.track;
writeFileSync('src/data/race-recording.json',JSON.stringify(raw.map((r: {seconds: number;reply: RaceReply})=>({seconds:r.seconds,state:new LiveEngineDriver(PythonRaceEngine.fromReply(r.reply),track as never).getState()}))));
