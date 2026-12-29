import { entry } from "../core/entry.ts";
Deno.test("cycle entry", () => {
  if (entry(2) !== 0) throw Error("Unexpected result");
});
