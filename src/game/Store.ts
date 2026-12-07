import { useEffect, useState } from 'preact/hooks';

/** Простое хранилище состояния интерфейса с подпиской. */
export class Store<T extends object> {
  private listeners = new Set<() => void>();
  constructor(private state: T) {}
  get(): T { return this.state; }
  set(patch: Partial<T>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }
  subscribe(l: () => void) { this.listeners.add(l); return () => this.listeners.delete(l); }
}

/** Подписка компонента на хранилище. Всегда возвращает актуальное состояние (без устаревших копий). */
export function useStore<T extends object>(store: Store<T>): T {
  const [, force] = useState(0);
  useEffect(() => {
    const off = store.subscribe(() => force((x) => x + 1));
    force((x) => x + 1); // изменения между первым рендером и подпиской
    return () => { off(); };
  }, [store]);
  return store.get();
}
