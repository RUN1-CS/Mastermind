import {
  Blocks,
  CodeXml,
  Cloud,
  Cpu,
  Database,
  FlaskConical,
  Folder,
  GitBranch,
  Layers,
  Rocket,
  Server,
  ShieldCheck,
} from "lucide-vue-next";

/** Icons an admin can choose for a division. Unknown names fall back to a folder. */
export const DIVISION_ICONS = {
  blocks: Blocks,
  "code-xml": CodeXml,
  cloud: Cloud,
  cpu: Cpu,
  database: Database,
  "flask-conical": FlaskConical,
  folder: Folder,
  "git-branch": GitBranch,
  layers: Layers,
  rocket: Rocket,
  server: Server,
  "shield-check": ShieldCheck,
} as const;

export function divisionIcon(name: string) {
  return DIVISION_ICONS[name as keyof typeof DIVISION_ICONS] ?? Folder;
}
