import { run as wrapped } from "./b.ts";
export function entry(n: number): number {
  return wrapped(n);
}
export function late(path: string) {
  return import(path);
}
