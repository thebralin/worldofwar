// Вкладка панели своего города: последняя выбранная запоминается до перезагрузки.
// Отдельный модуль — чтобы и список армий мог открыть нужную вкладку (авиакрыло → «Войска» его аэродрома),
// в том числе у уже открытой панели (подписка).
export type ProvTab = 'info' | 'build' | 'army';
let last: ProvTab = 'info';
const subs = new Set<(t: ProvTab) => void>();
export const lastProvTab = () => last;
export function setProvTab(t: ProvTab) { last = t; for (const f of subs) f(t); }
export function onProvTab(f: (t: ProvTab) => void): () => void { subs.add(f); return () => { subs.delete(f); }; }
