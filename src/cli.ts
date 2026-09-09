import { config } from "./config.js";
import { connectors } from "./connectors/index.js";
import { aggregate } from "./core/aggregate.js";
import { KIND_LABEL } from "./core/classify.js";
import { buildIcs } from "./core/ics.js";
import type { Assignment, AssignmentKind } from "./connectors/types.js";

const wantsIcs = process.argv.includes("--ics");
const showPrep = config.showPrep || process.argv.includes("--all");

/** MUST STUDY first, then things to hand in, then reading. */
const KIND_ORDER: AssignmentKind[] = ["exam", "assignment", "prep"];

async function main() {
  const configured = connectors.filter((c) => c.isConfigured());

  if (configured.length === 0) {
    console.error(
      "No sources configured. Copy .env.example to .env and fill in at least one.\n" +
        "See docs/INFO-NEEDED.md.",
    );
    process.exit(1);
  }

  const results = await Promise.all(
    configured.map(async (c) => {
      try {
        const items = await c.fetchAssignments();
        if (!wantsIcs) console.error(`  ${c.name}: ${items.length} items`);
        return items;
      } catch (err) {
        console.error(`  ${c.name}: FAILED — ${(err as Error).message}`);
        return [] as Assignment[];
      }
    }),
  );

  const horizon = Date.now() + config.lookaheadDays * 864e5;
  const all = aggregate(results).filter(
    (a) => !a.dueAt || new Date(a.dueAt).getTime() <= horizon,
  );

  if (wantsIcs) {
    process.stdout.write(buildIcs(all));
    return;
  }

  print(all);
}

function print(items: Assignment[]) {
  const now = Date.now();
  const recent = items.filter(
    (a) => !a.dueAt || new Date(a.dueAt).getTime() >= now - 10 * 864e5,
  );

  const dateFmt = new Intl.DateTimeFormat("en-US", {
    weekday: "short", month: "short", day: "numeric", timeZone: config.timezone,
  });
  const timeFmt = new Intl.DateTimeFormat("en-US", {
    weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", timeZone: config.timezone,
  });
  const when = (a: Assignment) =>
    !a.dueAt ? "no due date" : (a.allDay ? dateFmt : timeFmt).format(new Date(a.dueAt));

  const rel = (a: Assignment) => {
    if (!a.dueAt) return "";
    const d = Math.round((new Date(a.dueAt).getTime() - now) / 864e5);
    if (d < 0) return `overdue ${-d}d`;
    if (d === 0) return "TODAY";
    if (d === 1) return "tomorrow";
    return `in ${d}d`;
  };

  console.log(`\n  WHAT'S DUE — next ${config.lookaheadDays} days\n`);

  for (const kind of KIND_ORDER) {
    if (kind === "prep" && !showPrep) continue;

    const list = recent
      .filter((a) => a.kind === kind)
      .sort((x, y) => (x.dueAt ?? "9999").localeCompare(y.dueAt ?? "9999"));

    console.log(`  ${KIND_LABEL[kind]}  (${list.length})`);
    if (list.length === 0) {
      console.log("     —\n");
      continue;
    }
    for (const a of list) {
      const mark = a.submitted ? "[done]" : "[ ]   ";
      console.log(
        `   ${mark} ${when(a).padEnd(22)} ${rel(a).padEnd(12)} ${a.course}  —  ${a.title}`,
      );
    }
    console.log("");
  }

  if (!showPrep) {
    const prep = recent.filter((a) => a.kind === "prep").length;
    if (prep) {
      console.log(`  (+ ${prep} prep / reading items hidden — run \`npm run due -- --all\` to show)\n`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
