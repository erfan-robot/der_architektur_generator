import type { Delta, Position } from "./types.ts";
export function translate(position: Position, delta: Delta): Position {
  return { x: position.x + delta.x, y: position.y + delta.y };
}
