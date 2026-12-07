// Земли страны (плейтест 5: «сколько городов у врага осталось и все его провинции — а не искать вручную»).
// Сводка (провинций, городов, сколько занято нами / другими) и список: города первыми, клик — показать на карте.
import { useState } from 'preact/hooks';
import type { Game } from '../game/Game';
import type { Snapshot } from '../data/types';

export function CountryLands({ game, snap, cid, me }: { game: Game; snap: Snapshot; cid: string; me: string | null }) {
  const [open, setOpen] = useState(false);
  const cities = new Set(snap.cities);
  const list = [...game.owners].filter(([, o]) => o === cid).map(([p]) => p);
  const cap = snap.capitals[cid];
  const ctl = (p: number) => game.controller(p);
  const byUs = list.filter((p) => me && ctl(p) === me).length;
  const byOthers = list.filter((p) => { const c = ctl(p); return c && c !== cid && c !== me; }).length;
  const nCities = list.filter((p) => cities.has(p)).length;
  const freeCities = list.filter((p) => cities.has(p) && ctl(p) === cid).length;
  // порядок: столица, города, остальное; внутри — по имени
  const name = (p: number) => game.province(p)?.name ?? '?';
  const sorted = [...list].sort((a, b) => Number(b === cap) - Number(a === cap) || Number(cities.has(b)) - Number(cities.has(a)) || name(a).localeCompare(name(b), 'ru'));
  return (
    <div class="lands">
      <div class="row gap small">
        <span class="grow">
          Провинций <b>{list.length}</b> · городов <b>{nCities}</b>{nCities !== freeCities ? <span class="k"> (в их руках {freeCities})</span> : null}
          {byUs > 0 && <span class="pos"> · занято нами {byUs}</span>}
          {byOthers > 0 && <span class="k"> · другими {byOthers}</span>}
        </span>
        {list.length > 0 && <button class="mini" onClick={() => setOpen(!open)}>{open ? 'Скрыть' : 'Все земли'}</button>}
      </div>
      {open && (
        <div class="multi-list lands-list">
          {sorted.map((p) => {
            const c = ctl(p);
            return (
              <button class="multi-row" title="Закрыть окно и показать на карте" onClick={() => { game.openModal(null); game.showOnMap(p); }}>
                <span class="grow ell">{p === cap ? '★ ' : cities.has(p) ? '■ ' : ''}{name(p)}</span>
                {c && c !== cid && <span class={'small ' + (c === me ? 'pos' : 'k')}>{c === me ? 'занята нами' : `занята: ${game.shortName(c)}`}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
