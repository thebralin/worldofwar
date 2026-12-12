// Какие события игры звучат и как (решение 2026-12-07). Звучит только то, что касается игрока,
// иначе мировые войны ИИ превратят игру в сплошной грохот.
import type { GameEvent } from '../data/types';
import type { SfxId } from './synth';

/** Звук события для игрока me (null — без звука) */
export function eventSfx(e: GameEvent, me: string | null): SfxId | null {
  if (!me) return null;
  switch (e.kind) {
    case 'battle': return e.winner === me ? 'victory' : e.loser === me ? 'defeat' : null;
    case 'nuke': return 'nuke'; // слышно всем: такое не пропустить
    case 'airDrop': return e.owner === me ? 'drop' : null;
    case 'navalBattle': return e.winner === me || e.loser === me ? 'naval' : null;
    case 'occupied': return e.by === me ? 'capture' : e.from === me ? 'lost' : null;
    case 'citySacked': return e.by === me ? 'coins' : e.from === me ? 'lost' : null;
    case 'colonized': return e.by === me ? 'built' : null;
    case 'war': return e.a === me || e.b === me ? 'war' : null;
    case 'allyJoined': return e.ally === me || e.enemy === me ? 'war' : null;
    case 'peace': return e.a === me || e.b === me ? 'peace' : null;
    case 'techDone': return e.country === me ? 'tech' : null;
    case 'eraUp': return e.country === me ? 'era' : null;
    case 'built': case 'cityFounded': case 'cityGrew': return e.country === me ? 'built' : null;
    case 'shipsBuilt': return e.owner === me ? 'built' : null;
    case 'upgraded': return e.country === me ? 'built' : null;
    case 'recruited': return e.owner === me ? 'recruit' : null;
    case 'landed': return e.owner === me ? 'attack' : null;
    case 'dealDone': return (e.from === me || e.to === me) && e.accepted ? 'coins' : e.from === me ? 'bad' : null;
    case 'diplo': return e.from === me ? (e.accepted ? 'coins' : 'bad') : e.to === me && e.accepted ? 'coins' : null;
    case 'peaceRejected': return e.from === me ? 'bad' : null;
    case 'peaceOffer': case 'dealOffer': case 'proposal': case 'allyAtWar': return e.to === me ? 'notice' : null;
    case 'conference': return e.loser === me ? 'defeat' : e.parts.includes(me) ? 'notice' : null;
    case 'election': case 'newRuler': case 'govChanged': return e.country === me ? 'notice' : null;
    case 'rulerDied': return e.country === me ? 'lost' : null;
    case 'armyDestroyed': case 'fleetDestroyed': return e.owner === me ? 'lost' : null;
    case 'revolt': case 'unrest': case 'breakaway': case 'cityDeclined': return e.country === me ? 'bad' : null;
    case 'coalition': return e.against === me ? 'bad' : null;
    case 'treatyBroken': return e.with === me ? 'bad' : null;
    case 'trainingLost': case 'cannotRecruit': case 'notEnough': return e.owner === me ? 'bad' : null;
    case 'eliminated': return e.country === me ? 'defeat' : null;
    default: return null;
  }
}

/** Звук начала боя по эпохе: мечи — Античность и Средневековье, мушкеты и пушки — Порох и Индустриальная, далее — артиллерия и пулемёты */
export function battleSfx(era: number, naval = false): SfxId {
  if (naval) return 'naval';
  return era <= 2 ? 'battleAncient' : era <= 4 ? 'battleGunpowder' : 'battleModern';
}
