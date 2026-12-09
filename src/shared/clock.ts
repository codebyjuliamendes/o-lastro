// Relógio injetável (testes de janela de silêncio/limite de frequência sem depender da hora real).
export interface Clock {
  now(): Date;
}
export const CLOCK = Symbol('CLOCK');
export const systemClock: Clock = { now: () => new Date() };
