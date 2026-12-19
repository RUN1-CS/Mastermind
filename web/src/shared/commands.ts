export interface Command {
  id: string;
  group: "navigate" | "divisions" | "channels" | "admin" | "actions";
  label: string;
  /** Extra text to match, such as the name in the other language and the address. */
  keywords: string[];
  run: () => void;
}

const normalize = (value: string) =>
  value.toLocaleLowerCase().normalize("NFKC");

/** Filters and ranks commands: label prefix first, then label contains, then keywords. Empty query keeps the original order. */
export function rankCommands(commands: Command[], query: string): Command[] {
  const q = normalize(query.trim());
  if (!q) return commands;
  const scored = commands.flatMap((command) => {
    const label = normalize(command.label);
    if (label.startsWith(q)) return [{ command, score: 0 }];
    if (label.includes(q)) return [{ command, score: 1 }];
    if (command.keywords.some((k) => normalize(k).includes(q)))
      return [{ command, score: 2 }];
    return [];
  });
  return scored.sort((a, b) => a.score - b.score).map((entry) => entry.command);
}
