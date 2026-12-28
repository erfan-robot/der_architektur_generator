import { Player } from "../actor/player.ts";
export function movePlayer(player: Player) {
  return player.move({ x: 1, y: 1 });
}
export async function lazy() {
  return await import("../core/math.ts");
}
export async function unknown(path: string) {
  return await import(path);
}
