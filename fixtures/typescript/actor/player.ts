import { type Position, translate } from "../core/mod.ts";
export class Player {
  constructor(public position: Position) {}
  move(delta: Position): Position {
    return translate(this.position, delta);
  }
}
