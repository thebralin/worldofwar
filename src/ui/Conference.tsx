// Мирная конференция (решение 2026-11-20, тема 12; переделка по плейтесту 4): панель слева, выбор — на карте.
// Победители по очереди берут провинции (клик по карте или по списку), вассалитет, репарации или пасуют.
// Кому ничего не по карману — пасует автоматически. Цены — те же, что в sim/conference.ts.
// Плейтест 5: панель больше не растёт за край экрана — кнопки нашего хода наверху, список «кто что взял» сжат.
import type { Game } from '../game/Game';
import type { Snapshot } from '../data/types';
import { CONF } from '../sim/conference';
import { Flag } from './Icons';
import { CollapseBtn, collapsedClass, isCollapsed } from './Collapse';

export function ConferencePanel({ game, snap, me }: { game: Game; snap: Snapshot; me: string }) {
  const c = snap.conference!;
  const turn = c.parts[c.turn];
  const mine = turn === me;
  const pts = c.score[me] ?? 0;
  const cost = (p: number) => game.confCost(p);
  const left = [...game.owners].filter(([p, o]) => o === c.loser && !c.taken[p]).map(([p]) => p);
  const vassalCost = Math.round(left.length * CONF.vassalPerProvince);
  // своя оккупация — первой, потом дешевле; только то, на что хватает очков
  const list = left.filter((p) => cost(p) <= pts)
    .sort((a, b) => Number(game.controllers.get(b) === me) - Number(game.controllers.get(a) === me) || cost(a) - cost(b) || a - b);
  const name = (cid: string) => game.shortName(cid);
  // кто что взял — по участникам
  const takenBy = (w: string) => Object.entries(c.taken).filter(([, x]) => x === w).map(([p]) => game.province(Number(p))?.name ?? '?');
  const imVassal = snap.treaties.some((t) => t.kind === 'vassal' && t.b === me);
  return (
    <div class={'p conf' + collapsedClass(game, 'conf')}>
      <div class="bar"><span class="row ell grow"><Flag cid={c.loser} color={game.countryColors.get(c.loser)!} w={22} h={15} /><span class="h ell">Мирная конференция: {name(c.loser)}</span></span>
        {/* свёрнута — в заголовке видно, чей ход */}
        {isCollapsed(game, 'conf') && <span class="small k nowrap">{mine ? `наш ход · ${pts} оч.` : turn ? `ходит ${name(turn)}` : ''}</span>}
        <CollapseBtn game={game} k="conf" />
      </div>
      <div class="body">
        {me !== c.loser && (
          <div class="k small">
            Игра на паузе. Победители ходят по очереди: за ход — одна провинция или одно условие.
            {' '}<b>Кликайте на карте по провинциям проигравшего ({name(c.loser)})</b> — над ними цена в очках (жёлтая — хватает, красная — нет).
            Своя оккупация дешевле, занятое союзником — дороже. Нечего взять — пас ставится сам.
          </div>
        )}
        {me === c.loser && <div class="state bad">Мы проиграли — победители делят наши земли.</div>}
        {me !== c.loser && !mine && turn && <div class="k small">Ходит {name(turn)}…</div>}
        {mine && (
          <>
            <div class="row gap wrap">
              <b class="small">Наш ход · {pts} оч.</b>
              <button class="mini" disabled={!!c.vassal || pts < vassalCost || imVassal}
                title={imVassal ? 'Вассал не может брать вассалов' : 'Проигравший станет нашим вассалом: 25% золота и воюет за нас'}
                onClick={() => game.conferenceAct({ kind: 'vassal' })}>Вассалитет ({vassalCost})</button>
              <button class="mini" disabled={c.reparations.includes(me) || pts < CONF.reparations} title={`${Math.round(CONF.reparationShare * 100)}% их золота ежегодно, ${CONF.reparationYears} лет`} onClick={() => game.conferenceAct({ kind: 'reparations' })}>Репарации ({CONF.reparations})</button>
              <button class="mini ml-auto" title="Больше ничего не брать — мы выходим из дележа, остальные доделят без нас" onClick={() => game.conferenceAct({ kind: 'pass' })}>Закончить</button>
            </div>
            {list.length > 0 ? (
              <div class="multi-list conf-list">
                {list.map((p) => {
                  const k = cost(p), ctl = game.controllers.get(p);
                  return (
                    <div class="multi-row">
                      <button class="link grow ell" title="Показать на карте" onClick={() => { game.focus(p); game.select(p); }}>{snap.cities.includes(p) ? '■ ' : ''}{game.province(p)?.name}</button>
                      <span class="k small ell">{ctl === me ? 'наша оккупация' : ctl ? `занята: ${name(ctl)}` : ''}</span>
                      <button class="mini detach" onClick={() => game.conferenceAct({ kind: 'take', province: p })}>взять · {k}</button>
                    </div>
                  );
                })}
              </div>
            ) : <div class="k small">На провинции очков не хватает.</div>}
          </>
        )}
        <div class="conf-parts">
          {c.parts.map((p, i) => {
            const got = takenBy(p);
            const extra = [...(c.vassal === p ? ['вассалитет'] : []), ...(c.reparations.includes(p) ? ['репарации'] : [])];
            return (
              <div class={'conf-part' + (i === c.turn ? ' conf-turn' : '')}>
                <div class="row gap small">
                  <Flag cid={p} color={game.countryColors.get(p)!} w={18} h={12} />
                  <span class="grow ell">{i === c.turn ? '▶ ' : ''}{name(p)}{p === me ? ' (мы)' : ''}{c.passed.includes(p) ? ' · закончил' : ''}</span>
                  <b>{c.score[p]} оч.</b>
                </div>
                {(got.length > 0 || extra.length > 0) && (
                  // полный список рос без предела — пишем число и последние три, всё — в подсказке
                  <div class="small k conf-got" title={got.join(', ')}>
                    Взял: {[
                      ...(got.length ? [`провинций ${got.length} (${got.length > 3 ? '…, ' : ''}${got.slice(-3).join(', ')})`] : []),
                      ...extra,
                    ].join(', ')}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {(c.others?.length ?? 0) > 0 && <div class="small k">Без вклада в войну (в дележе не участвуют, получают мир): {c.others!.map(name).join(', ')}</div>}
      </div>
    </div>
  );
}
