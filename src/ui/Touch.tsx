// Сенсорный режим (телефоны и планшеты, решение 2026-12-08, AI/MOBILE.md):
// полоска подтверждения приказа, инструменты выбора, настройки, подсказки кнопок удержанием.
import type { Game, TouchPref } from '../game/Game';
import type { Snapshot } from '../data/types';
import { Icon } from './Icons';

/** Цель приказа, показанная касанием: что будет, прогноз боя, «✓» / «✕». Второе касание той же провинции — тоже приказ */
export function AimBar({ game, snap }: { game: Game; snap: Snapshot }) {
  const s = game.store.get();
  const aim = s.aim;
  if (!aim) return null;
  const p = game.province(aim.target);
  if (!p) return null;
  const info = game.aimInfo(aim.target);
  const f = aim.forecast;
  const who = s.multi.length > 1 ? `${s.multi.length} армии` : s.selectedFleet ? 'Флот' : snap.armies.find((a) => a.id === s.selectedArmy)?.name ?? '';
  return (
    <div class={'p aim-bar ' + info.tone}>
      <div class="grow">
        <div><b class="aim-verb">{info.verb}</b> · {p.name}</div>
        <div class="k small">
          {who}
          {info.note ? ` · ${info.note}` : ''}
          {info.tone === 'attack' && !s.selectedFleet && s.multi.length <= 1 && (f ? ` · победа ${Math.round(f.winChance * 100)}%` : ' · считаю прогноз…')}
          {info.tone !== 'no' && ' · ещё раз коснитесь цели или ✓'}
        </div>
      </div>
      {info.tone !== 'no' && <button class="sq accent" aria-label="Отдать приказ" onClick={() => game.confirmAim()}><Icon name="check" size={16} width={2.6} color="#111" /></button>}
      <button class="sq" aria-label="Отменить цель" onClick={() => game.cancel()}><Icon name="close" size={14} /></button>
    </div>
  );
}

/** Инструменты выбора на карте (замена Shift+клик, Shift+рамка) — только в сенсорном режиме */
export function TouchTools({ game }: { game: Game }) {
  const s = game.store.get();
  if (s.orderMode || s.settleMode || s.dealPick) return null;
  return (
    <div class="p touch-tools">
      <button class={s.multiAdd ? 'on' : ''} title="Касание по своей армии добавляет её в группу или убирает" onClick={() => game.toggleMultiAdd()}>+ в группу</button>
      <button class={s.boxMode ? 'on' : ''} title="Следующее движение пальцем рисует рамку — выделит армии внутри" onClick={() => game.toggleBoxMode()}>Рамка</button>
      <button title="Выделить все свои армии на экране" onClick={() => game.selectOnScreen(false)}>Все на экране</button>
      <button title="Выделить свои армии на экране, которые стоят без дела" onClick={() => game.selectOnScreen(true)}>Свободные</button>
      <button title="По очереди выбирает армии без дела (не в корпусе) и показывает их" onClick={() => game.nextIdle()}>Следующая ›</button>
    </div>
  );
}

/** Настройки управления в меню игры */
export function ControlsBlock({ game }: { game: Game }) {
  const s = game.store.get();
  const prefs: [TouchPref, string][] = [['auto', 'Авто'], ['on', 'Сенсорное'], ['off', 'Мышь']];
  return (
    <>
      <div class="k small">Управление</div>
      <div class="row gap wrap">
        {prefs.map(([v, t]) => <button class={'mini' + (s.touchPref === v ? ' on' : '')} onClick={() => game.setTouchPref(v)}>{t}</button>)}
      </div>
      <div class="k small">«Авто» — сенсорное по первому касанию экрана, обычное — по движению мыши.</div>
      {s.touch && (
        <>
          <button class="mini" onClick={() => game.enterFullscreen()}>На весь экран</button>
          <div class="k small">Приказ касанием</div>
          <div class="row gap wrap">
            <button class={'mini' + (!s.oneTap ? ' on' : '')} onClick={() => game.setOneTap(false)}>Два касания</button>
            <button class={'mini' + (s.oneTap ? ' on' : '')} onClick={() => game.setOneTap(true)}>Одно касание</button>
          </div>
          <div class="k small">{s.oneTap ? 'Касание провинции сразу отдаёт приказ выбранной армии.' : 'Первое касание показывает цель и прогноз, второе (или ✓) — приказ. Удержание — приказ сразу.'}</div>
        </>
      )}
    </>
  );
}

/**
 * Подсказки кнопок удержанием пальца: у кнопок есть title, но на телефоне наведения нет.
 * Удержание ~0,5 с показывает текст над кнопкой; отпускание после подсказки не нажимает кнопку.
 */
export function installTouchTips() {
  let timer = 0, tip: HTMLDivElement | null = null, suppress = false, startX = 0, startY = 0;
  const hide = () => { clearTimeout(timer); tip?.remove(); tip = null; };
  document.addEventListener('pointerdown', (e) => {
    hide();
    if (e.pointerType !== 'touch') return;
    const el = (e.target as HTMLElement)?.closest?.('#ui [title]') as HTMLElement | null;
    if (!el || !el.title) return;
    startX = e.clientX; startY = e.clientY;
    timer = window.setTimeout(() => {
      const r = el.getBoundingClientRect();
      tip = document.createElement('div');
      tip.className = 'touch-tip';
      tip.textContent = el.title;
      document.body.appendChild(tip);
      const w = tip.offsetWidth, h = tip.offsetHeight;
      const x = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
      const y = r.top - h - 8 > 8 ? r.top - h - 8 : r.bottom + 8;
      tip.style.left = `${x}px`; tip.style.top = `${y}px`;
      suppress = true;
      navigator.vibrate?.(10);
    }, 500);
  }, true);
  document.addEventListener('pointermove', (e) => { if (!tip && Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) > 10) clearTimeout(timer); }, true);
  document.addEventListener('pointerup', () => { clearTimeout(timer); if (tip) setTimeout(hide, 1600); }, true);
  document.addEventListener('pointercancel', hide, true);
  // клик после показанной подсказки не срабатывает (человек хотел узнать, что делает кнопка)
  document.addEventListener('click', (e) => { if (suppress) { suppress = false; e.stopPropagation(); e.preventDefault(); } }, true);
  // долгое нажатие не должно открывать системное меню (выделить/копировать)
  document.addEventListener('contextmenu', (e) => { if ((e.target as HTMLElement)?.closest?.('#ui')) e.preventDefault(); });
}
