// Своё окно подтверждения вместо браузерного confirm() (просьба владельца 2026-12-12):
// в стиле игры, не блокирует вкладку, на телефоне — крупные кнопки. Вызов: ask('Текст?', { ok: 'Удалить' }).then(...)
// или askThen('Текст?', () => действие, { ok: 'Удалить' }).
import { useEffect, useState } from 'preact/hooks';

export interface AskOpts {
  /** надпись на кнопке подтверждения (по умолчанию «Да») */
  ok?: string;
  /** надпись на кнопке отмены */
  cancel?: string;
  /** заголовок окна */
  title?: string;
  /** опасное действие — кнопка красная (по умолчанию да) */
  danger?: boolean;
}
interface Pending extends AskOpts { text: string; done: (v: boolean) => void }

let current: Pending | null = null;
const subs = new Set<() => void>();
const notify = () => { for (const f of subs) f(); };

/** Спросить игрока; промис вернёт true, если нажато «Да» */
export function ask(text: string, opts: AskOpts = {}): Promise<boolean> {
  current?.done(false); // предыдущий вопрос — отменён
  return new Promise((resolve) => {
    const pend: Pending = { ...opts, text, done: (v) => { if (current === pend) { current = null; notify(); } resolve(v); } };
    current = pend;
    notify();
  });
}
/** Спросить и, если «Да», выполнить действие */
export function askThen(text: string, action: () => void, opts: AskOpts = {}) { void ask(text, opts).then((v) => { if (v) action(); }); }
/** Открыт ли вопрос (Esc закрывает сначала его, а не окно под ним) */
export const asking = () => !!current;
export function closeAsk() { current?.done(false); }

/** Окно вопроса — поверх всего, в т.ч. других окон */
export function ConfirmHost() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((x) => x + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  useEffect(() => {
    if (!current) return;
    const key = (e: KeyboardEvent) => {
      if (!current) return;
      if (e.code === 'Escape') { e.stopPropagation(); current.done(false); }
      else if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); e.stopPropagation(); current.done(true); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });
  const q = current;
  if (!q) return null;
  return (
    <div class="modal-bg ask-bg" onClick={() => q.done(false)}>
      <div class="p modal ask" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div class="bar"><span class="h">{q.title ?? 'Подтверждение'}</span></div>
        <div class="body">
          <div class="ask-text">{q.text}</div>
          <div class="row gap">
            <button class="btn grow" onClick={() => q.done(false)}>{q.cancel ?? 'Отмена'}</button>
            <button class={(q.danger === false ? 'btn accent-btn' : 'btn-red') + ' grow'} autoFocus onClick={() => q.done(true)}>{q.ok ?? 'Да'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
