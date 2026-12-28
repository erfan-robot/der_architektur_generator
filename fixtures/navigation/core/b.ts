import { run as other } from "./a.ts";
export function run(n: number): number {
  return n > 0 ? other(n - 1) : 0;
}
