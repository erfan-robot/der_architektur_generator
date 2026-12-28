// Only the generator's own sanitized roadmap and synthetic fixture export.
import { artifactNames } from "../src/output.ts";
async function directory(
  path: string,
  names: readonly string[],
  directories: readonly string[] = [],
) {
  const stat = await Deno.lstat(path);
  if (!stat.isDirectory || stat.isSymlink) {
    throw Error("Unsafe directory: " + path);
  }
  for await (const entry of Deno.readDir(path)) {
    if (
      entry.isSymlink ||
      !(entry.isFile && names.includes(entry.name) ||
        entry.isDirectory && directories.includes(entry.name))
    ) throw Error("Unexpected public item: " + entry.name);
  }
}
const roadmap = "dist/plantool-pages",
  demo = "dist/demo-architecture",
  semantic = "dist/semantic-demo",
  own = "dist/own-architecture",
  site = "dist/site";
await directory(roadmap, ["index.html", ".nojekyll"]);
await directory(demo, [...artifactNames, ".architecture-output.json"]);
await directory(own, [...artifactNames, ".architecture-output.json"]);
await directory(semantic, [...artifactNames, ".architecture-output.json"]);
await Deno.mkdir(site, { recursive: true });
await directory(site, ["index.html", ".nojekyll"], [
  "example",
  "typescript",
  "architecture",
]);
await Deno.mkdir(site + "/example", { recursive: true });
await directory(site + "/example", artifactNames);
await Deno.mkdir(site + "/typescript", { recursive: true });
await directory(site + "/typescript", artifactNames);
await Deno.mkdir(site + "/architecture", { recursive: true });
await directory(site + "/architecture", artifactNames);
const html = await Deno.readTextFile(roadmap + "/index.html");
const nav =
  '<nav style="padding:14px 20px;background:#172439"><a style="color:#50d9cf" href="./architecture/architecture.html">Echte Projektarchitektur ↗</a> · <a style="color:#50d9cf" href="./example/architecture.html">Architektur-Generator · Godot-Beispiel ↗</a> · <a style="color:#50d9cf" href="./typescript/architecture.html">TypeScript-Beispiel ↗</a></nav>';
const root = html.replace(/<body(?:\s[^>]*)?>/, (m) => m + nav);
if (root === html) throw Error("Unexpected Plantool HTML");
await Deno.writeTextFile(site + "/index.html", root);
await Deno.writeTextFile(site + "/.nojekyll", "");
for (const n of artifactNames) {
  const value = await Deno.readTextFile(demo + "/" + n);
  const linked = n === "architecture.html"
    ? value.replace("<main><nav>", '<main><nav><a href="../">← Roadmap</a>')
    : value;
  if (n === "architecture.html" && linked === value) {
    throw Error("Unexpected architecture HTML");
  }
  await Deno.writeTextFile(site + "/example/" + n, linked);
}
for (
  const [source, target] of [[semantic, "typescript"], [own, "architecture"]]
) {
  for (const n of artifactNames) {
    const value = await Deno.readTextFile(source + "/" + n);
    const linked = n === "architecture.html"
      ? value.replace("<main><nav>", '<main><nav><a href="../">← Roadmap</a>')
      : value;
    if (n === "architecture.html" && linked === value) {
      throw Error("Unexpected semantic HTML");
    }
    await Deno.writeTextFile(site + "/" + target + "/" + n, linked);
  }
}
console.log("Prepared public roadmap and synthetic architecture example.");
