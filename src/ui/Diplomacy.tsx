// Окно дипломатии: страны, отношения, договоры, предложения.
import { sumMen } from '../data/units';
import { askThen } from './Confirm';
import { ERA_ROMAN } from '../data/tech';
import type { Game } from '../game/Game';
import { useStore } from '../game/Store';
import { useEffect, useState } from 'preact/hooks';
import type { DiploAction, Snapshot, Treaty } from '../data/types';
import { Flag, Icon } from './Icons';
import { IncomingDeals } from './Deal';
import { CountryLands } from './Lands';

const ACT_RU: Record<DiploAction, string> = {
  gift: 'Подарок (50 з)', pact: 'Пакт о ненападении', trade: 'Торговое соглашение', alliance: 'Союз', vassalize: 'Предложить вассалитет',
  cancelPact: 'Разорвать пакт', cancelAlliance: 'Разорвать союз', cancelTrade: 'Прекратить торговлю', cancelAccess: 'Отменить право прохода', releaseVassal: 'Отпустить вассала',
};
const PROP_RU = { pact: 'пакт о ненападении', trade: 'торговое соглашение', alliance: 'союз', vassalize: 'стать их вассалом' };

function relations(snap: Snapshot, me: string, other: string) {
  const t = (k: Treaty['kind']) => snap.treaties.some((x) => x.kind === k && ((x.a === me && x.b === other) || (k !== 'vassal' && x.a === other && x.b === me)));
  return {
    war: snap.wars.some((w) => (w.a === me && w.b === other) || (w.a === other && w.b === me)),
    pact: t('pact'), alliance: t('alliance'), trade: t('trade'), access: t('access'),
    ourVassal: snap.treaties.some((x) => x.kind === 'vassal' && x.a === me && x.b === other),
    ourOverlord: snap.treaties.some((x) => x.kind === 'vassal' && x.a === other && x.b === me),
    coalitionVsUs: (snap.coalitions[me] ?? []).includes(other),
  };
}

const opColor = (v: number) => (v >= 30 ? 'var(--pos)' : v <= -30 ? 'var(--neg)' : 'var(--text)');

export function DiplomacyWindow({ game, snap, target }: { game: Game; snap: Snapshot; target: string | null }) {
  const s = useStore(game.store);
  const me = s.player!;
  const ops = snap.opinions[me] ?? {};
  const myProvs = new Set([...game.owners].filter(([, c]) => c === me).map(([p]) => p));
  // соседи — первыми
  const nb = new Set<string>();
  for (const p of myProvs) {
    const pr = game.province(p)!;
    for (const n of pr.straits ? pr.neighbors.concat(pr.straits) : pr.neighbors) { const o = game.owners.get(n); if (o && o !== me) nb.add(o); }
  }
  // поиск по названию (плейтест 7: в длинном списке «пропадали» страны — бывшие враги с низким мнением уезжали в самый низ)
  const [q, setQ] = useState('');
  const qq = q.trim().toLowerCase();
  const list = Object.keys(ops)
    .filter((c) => !qq || (game.countryNames.get(c) ?? c).toLowerCase().includes(qq) || game.shortName(c).toLowerCase().includes(qq))
    .sort((a, b) => Number(nb.has(b)) - Number(nb.has(a)) || ops[b] - ops[a]);
  const truceLeft = (c: string) => {
    const t = snap.truces.find((x) => (x.a === me && x.b === c) || (x.a === c && x.b === me));
    return t && t.until > snap.tick ? t.until - snap.tick : 0; // тиков; срок — game.ticksToText (по календарю эпохи)
  };
  const incoming = snap.proposals.filter((p) => p.to === me);
  const coalition = snap.coalitions[me] ?? [];
  // без выбранной страны правая половина окна пустовала — показываем первого в списке (ближайшего соседа)
  const sel = target && snap.countries[target]?.alive && target !== me ? target : list.find((c) => snap.countries[c]?.alive) ?? null;
  // выбор «по умолчанию» оформляем как обычный выбор — тогда Game запросит оценки действий (diploPreview)
  useEffect(() => { if (!target && sel) game.openModal({ kind: 'diplo', target: sel }); }, [target, sel]);
  return (
    <div class="modal-bg" onClick={() => game.openModal(null)}>
      <div class="p modal wide" onClick={(e) => e.stopPropagation()}>
        <div class="bar">
          <span class="h">Дипломатия</span>
          <span class="row gap">
            <span class="small k" title="Угроза растёт от захватов. Высокая угроза — соседи объединяются в коалицию">Наша угроза: <b style={{ color: snap.countries[me].threat > 25 ? 'var(--neg)' : 'var(--text)' }}>{Math.round(snap.countries[me].threat)}</b></span>
            <button class="x" aria-label="Закрыть" onClick={() => game.openModal(null)}><Icon name="close" size={14} /></button>
          </span>
        </div>
        <div class="body">
          {coalition.length > 0 && <div class="occ small">Против нас коалиция: {coalition.map((c) => game.shortName(c)).join(', ')} — нападёте на одного, вступятся все.</div>}
          <IncomingDeals game={game} snap={snap} me={me} />
          {incoming.length > 0 && (
            <div class="incoming">
              {incoming.map((p) => (
                <div class="row gap in-row">
                  <Flag cid={p.from} color={game.countryColors.get(p.from)!} w={22} h={15} />
                  <span class="grow">{game.countryNames.get(p.from)} предлагает: <b>{PROP_RU[p.proposal]}</b></span>
                  <button class="mini accent-btn" onClick={() => game.answerProposal(p.from, p.proposal, true)}>Принять</button>
                  <button class="mini" onClick={() => game.answerProposal(p.from, p.proposal, false)}>Отказать</button>
                </div>
              ))}
            </div>
          )}
          <div class="diplo">
            <div class="d-list">
              <input class="d-search" type="search" placeholder={`Поиск страны (${Object.keys(ops).length})`} value={q}
                onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
              {list.length === 0 && <div class="k small">Ничего не найдено</div>}
              {list.map((c) => {
                const r = relations(snap, me, c);
                const tl = truceLeft(c);
                const ov = game.overlordOf(c);
                return (
                  <button class={'d-row' + (sel === c ? ' on' : '')} onClick={() => game.openModal({ kind: 'diplo', target: c })}>
                    <Flag cid={c} color={game.countryColors.get(c)!} w={22} h={15} />
                    <span class="grow ell">{game.shortName(c)}{ov && ov !== me ? <span class="k small"> · вассал {game.shortName(ov)}</span> : ''}{nb.has(c) ? '' : <span class="k small"> · далеко</span>}</span>
                    <span class="d-tags">
                      {r.war && <span class="tag-war">война</span>}
                      {r.alliance && <span class="tag-ok">союз</span>}
                      {r.pact && <span class="tag-n">пакт</span>}
                      {r.trade && <span class="tag-n">торг.</span>}
                      {r.access && <span class="tag-n">проход</span>}
                      {r.ourVassal && <span class="tag-ok">вассал</span>}
                      {r.ourOverlord && <span class="tag-n">сюзерен</span>}
                      {r.coalitionVsUs && <span class="tag-war">коал.</span>}
                      {tl > 0 && <span class="tag-n" title={`Перемирие после войны: ещё ≈ ${game.ticksToText(tl)} войну объявить нельзя`}>перем.</span>}
                    </span>
                    <b class="d-op" style={{ color: opColor(ops[c]) }}>{ops[c] > 0 ? '+' : ''}{ops[c]}</b>
                  </button>
                );
              })}
            </div>
            <div class="d-detail">
              {!sel && <div class="k small">Выберите страну слева. Число — что эта страна думает о нас (−200…+200).</div>}
              {sel && <CountryDetail game={game} snap={snap} me={me} c={sel} op={ops[sel] ?? 0} />}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Название страны-ссылка: открывает её в «Дипломатии» */
function CountryLink({ game, c, me }: { game: Game; c: string; me: string }) {
  if (c === me) return <b>мы</b>;
  return <button class="link" onClick={() => game.openModal({ kind: 'diplo', target: c })}>{game.shortName(c)}</button>;
}

function CountryDetail({ game, snap, me, c, op }: { game: Game; snap: Snapshot; me: string; c: string; op: number }) {
  const s = useStore(game.store);
  const st = snap.countries[c];
  const r = relations(snap, me, c);
  const men = snap.armies.filter((a) => a.owner === c).reduce((t, a) => t + sumMen(a.men), 0);
  const prev = s.diploPreview?.target === c ? s.diploPreview.previews : null;
  const pv = (a: DiploAction) => prev?.find((x) => x.action === a);
  const allies = snap.treaties.filter((t) => t.kind === 'alliance' && (t.a === c || t.b === c)).map((t) => (t.a === c ? t.b : t.a));
  const overlord = game.overlordOf(c);
  const vassals = game.vassalsOf(c);
  const warBlock = game.warBlock(me, c);
  const actions: DiploAction[] = [];
  if (!r.war) {
    actions.push('gift');
    if (!r.pact) actions.push('pact');
    if (!r.trade) actions.push('trade');
    if (!r.alliance && !r.ourVassal && !r.ourOverlord) actions.push('alliance');
    if (!r.ourVassal && !r.ourOverlord) actions.push('vassalize');
  }
  const cancels: DiploAction[] = [];
  if (r.pact) cancels.push('cancelPact');
  if (r.alliance) cancels.push('cancelAlliance');
  if (r.trade) cancels.push('cancelTrade');
  if (r.access) cancels.push('cancelAccess');
  if (r.ourVassal) cancels.push('releaseVassal');
  return (
    <div class="col">
      <div class="row gap">
        <Flag cid={c} color={game.countryColors.get(c)!} />
        <div class="grow">
          <div class="h">{game.countryNames.get(c)}</div>
          <div class="k small">провинций {st.provinces} · армии {Math.round(men).toLocaleString('ru-RU')} чел. · эпоха {ERA_ROMAN[st.era]} · угроза {Math.round(st.threat)}</div>
        </div>
        <div class="d-bigop" style={{ color: opColor(op) }} title="Их отношение к нам">{op > 0 ? '+' : ''}{op}</div>
      </div>
      <CountryLands game={game} snap={snap} cid={c} me={me} />
      {/* плейтест 7: видно, чей это вассал и чьи вассалы у страны (клик — открыть ту страну) */}
      {overlord && (
        <div class="small">
          {overlord === me
            ? <span class="k">Наш вассал — платит нам 25% золота и воюет в наших войнах.</span>
            : <><span class="k">Вассал: </span><CountryLink game={game} c={overlord} me={me} /><span class="k"> — платит ему 25% золота и воюет в его войнах.</span></>}
        </div>
      )}
      {vassals.length > 0 && (
        <div class="small">
          <span class="k">Вассалы ({vassals.length}): </span>
          {vassals.map((v, i) => <>{i > 0 && ', '}<CountryLink game={game} c={v} me={me} /></>)}
          <span class="k"> — вступятся за них в любой войне.</span>
        </div>
      )}
      {allies.length > 0 && (
        <div class="small">
          <span class="k">Союзники: </span>
          {allies.map((a, i) => <>{i > 0 && ', '}<CountryLink game={game} c={a} me={me} /></>)}
          <span class="k"> — вступятся за них в войне.</span>
        </div>
      )}
      {(r.alliance || r.ourVassal || r.ourOverlord) && (() => {
        // войны союзника, в которых мы не участвуем, — можно вступиться (плейтест 4)
        const theirWars = snap.wars.filter((w) => w.a === c || w.b === c).map((w) => (w.a === c ? w.b : w.a))
          .filter((e) => e !== me && !game.atWar(me, e) && !game.isFriendly(me, e));
        return theirWars.length > 0 && (
          <div class="col gap">
            <span class="small k">{game.shortName(c)} воюет без нас, противники:</span>
            {theirWars.map((e) => (
              <div class="row gap"><span class="grow small">{game.countryNames.get(e)}</span>
                <button class="mini red" onClick={() => game.cmd((m) => ({ type: 'joinWar', country: m, ally: c, enemy: e }))}>Вступить в войну</button></div>
            ))}
          </div>
        );
      })()}
      {r.war && (
        <div class="row gap"><span class="neg grow">Идёт война</span><button class="btn" onClick={() => game.openModal({ kind: 'peace', target: c })}>Мирные переговоры</button></div>
      )}
      {!r.war && <button class="btn good" title="Обмен в одном окне: золото (разово и ежегодно), провинции, ресурсы на время, договоры" onClick={() => game.openDeal(c)}>Сделка…</button>}
      <div class="d-actions">
        {actions.map((a) => {
          const p = pv(a);
          const veto = p?.reasons.find((x) => x.value === -999);
          return (
            <div class="d-act">
              <button class={'btn' + (p?.accept && !veto ? ' good' : '')} disabled={!!veto || !p} onClick={() => game.diplo(c, a)}>{ACT_RU[a]}</button>
              <span class="small">
                {!p ? <span class="k">оценка…</span> : veto ? <span class="neg">{veto.text}</span>
                  : <><b class={p.accept ? 'pos' : 'neg'}>{a === 'gift' ? '' : p.accept ? 'скорее согласятся' : 'скорее откажут'}</b>
                    {p.reasons.map((x) => <span class="k"> · {x.text} {x.value !== 0 && a !== 'gift' ? <span style={{ color: x.value > 0 ? 'var(--pos)' : 'var(--neg)' }}>{x.value > 0 ? '+' : ''}{x.value}</span> : ''}</span>)}</>}
              </span>
            </div>
          );
        })}
      </div>
      {cancels.length > 0 && (
        <div class="row gap">
          {cancels.map((a) => <button class="mini" onClick={() => { askThen(`${ACT_RU[a]}? Отношения ухудшатся.`, () => { game.diplo(c, a); }, { ok: ACT_RU[a] }); }}>{ACT_RU[a]}</button>)}
        </div>
      )}
      {!r.war && !r.alliance && !r.ourVassal && !r.ourOverlord && (
        <div class="row gap">
          <button class="btn-red" disabled={!!warBlock} onClick={() => game.openModal({ kind: 'war', target: c })}>Объявить войну…</button>
          {warBlock && <span class="small neg">{warBlock}</span>}
        </div>
      )}
      <div class="k small">Пакт: нельзя напасть без потери репутации. Торговля: +8% золота обоим и доступ к недостающим ресурсам партнёра. Союз: союзники вступают в оборонительные войны. Вассал отдаёт 25% золота и воюет за сюзерена.</div>
    </div>
  );
}
