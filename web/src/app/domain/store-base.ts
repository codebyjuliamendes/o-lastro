import { defaultSource, type StateSource } from './fonte';

/**
 * Store mínimo e único do app: estado imutável + assinantes + persistência pela porta `StateSource`.
 * `AppStore` (estado principal) e `SliceStore` (fatias por área) são este mesmo mecanismo com papéis diferentes.
 */
export class Store<T> {
  private state: T;
  private listeners = new Set<() => void>();
  constructor(
    readonly key: string,
    private readonly seed: () => T,
    private readonly source: StateSource = defaultSource,
    private readonly persist = true,
    initial?: T,
  ) {
    this.state = initial ?? source.read<T>(key) ?? seed();
  }
  getState = (): T => this.state;
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  set(next: T): void {
    this.state = next;
    if (this.persist) this.source.write(this.key, next);
    this.listeners.forEach((l) => l());
  }
  reset(): void {
    this.set(this.seed());
  }
}
