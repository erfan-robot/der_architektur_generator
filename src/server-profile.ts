/** Versioned, language-neutral roles for server projects. Names/folders remain local. */
export const serverProfileVersion = "server-layered-v1" as const;
export const serverRoles = [
  "domain",
  "application",
  "inbound",
  "outbound",
  "adapter",
  "composition",
  "test",
  "tool",
] as const;
export type ServerRole = typeof serverRoles[number];
export type ServerProfile = {
  profile: typeof serverProfileVersion;
  roles: Record<string, ServerRole>;
  productionRoots: string[];
};

// Arrows point from consumer to dependency. Infrastructure implements inward
// ports; composition wires implementations; tests/tools are never dependencies
// of production modules. Multiple modules with the same role are supported.
const allowed: Record<ServerRole, readonly ServerRole[]> = {
  domain: ["domain"],
  application: ["domain", "application"],
  inbound: ["domain", "application", "inbound"],
  outbound: ["domain", "application", "outbound"],
  adapter: ["domain", "application", "adapter", "outbound"],
  composition: [
    "domain",
    "application",
    "inbound",
    "outbound",
    "adapter",
    "composition",
  ],
  test: [
    "domain",
    "application",
    "inbound",
    "outbound",
    "adapter",
    "composition",
    "test",
  ],
  tool: [
    "domain",
    "application",
    "inbound",
    "outbound",
    "adapter",
    "composition",
    "tool",
  ],
};
export function roleAllows(from: ServerRole, to: ServerRole): boolean {
  return allowed[from].includes(to);
}
export function serverPolicy(profile: ServerProfile): Record<string, string[]> {
  const keys = Object.keys(profile.roles).sort();
  return Object.fromEntries(keys.map((from) => [
    from,
    keys.filter((to) =>
      from !== to && roleAllows(profile.roles[from], profile.roles[to])
    ),
  ]));
}
