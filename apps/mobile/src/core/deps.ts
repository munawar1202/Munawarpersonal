/** The outside world the core logic needs, passed in so tests can control it. */
export type Deps = {
  now: () => Date;
  newId: () => string;
};
