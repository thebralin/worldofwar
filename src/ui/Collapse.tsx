// Сворачиваемые панели (плейтест 5: «дать возможность сворачивать менюшки, которые не всегда нужны»).
// Панель с классом из collapsedClass() показывает только заголовок (.bar), остальное скрыто стилями (.p.collapsed).
// Состояние — Game.store.collapsed, запоминается в браузере (wow.collapsed).
import type { Game } from '../game/Game';
import { Icon } from './Icons';

/** Ключи панелей */
export type PanelKey = 'sidebar' | 'wars' | 'province' | 'army' | 'fleet' | 'conf' | 'notices' | 'multi';

export const isCollapsed = (game: Game, k: PanelKey) => !!game.store.get().collapsed[k];
export const collapsedClass = (game: Game, k: PanelKey) => (isCollapsed(game, k) ? ' collapsed' : '');

/** Кнопка «свернуть / развернуть» для заголовка панели */
export function CollapseBtn({ game, k }: { game: Game; k: PanelKey }) {
  const c = isCollapsed(game, k);
  return (
    <button class="x collapse-btn" aria-label={c ? 'Развернуть' : 'Свернуть'} title={c ? 'Развернуть' : 'Свернуть'}
      onClick={(e) => { e.stopPropagation(); game.toggleCollapsed(k); }}>
      <Icon name={c ? 'chevRight' : 'chevDown'} size={14} width={2.2} />
    </button>
  );
}
