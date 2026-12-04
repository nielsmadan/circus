(() => {
  const BrowserDate = Date;
  const fixed = Date.parse('2026-11-24T13:00:00Z');
  globalThis.Date = new Proxy(BrowserDate, {
    construct: (target, args) => Reflect.construct(target, args.length ? args : [fixed]),
    apply: () => new BrowserDate(fixed).toString(),
    get: (target, key) => (key === 'now' ? () => fixed : Reflect.get(target, key)),
  });
})();
