export interface Store<S> {
  subscribe(listener: () => void): () => void;
  getSnapshot(): S;
  set(next: S): void;
}

export function createStore<S>(initial: S): Store<S> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    set(next) {
      state = next;
      listeners.forEach((listener) => listener());
    },
  };
}
