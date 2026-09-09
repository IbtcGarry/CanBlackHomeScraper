import { config } from "./config.js";
import { connectors } from "./connectors/index.js";
import { aggregate, groupByBucket } from "./core/aggregate.js";
import { buildIcs } from "./core/ics.js";
import type { Assignment } from "./connectors/types.js";

const wantsIcs = process.argv.includes("--ics");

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
  const upcoming = items.filter((a) => {
    if (!a.dueAt) return true;
    return new Date(a.dueAt).getTime() >= Date.now() - 14 * 864e5;
  });

  console.log(`\n  ${upcoming.length} assignments (next ${config.lookaheadDays} days)\n`);

  const groups = groupByBucket(upcoming);
  const dateFmt = new Intl.DateTimeFormat("en-US", {
    weekday: "short", month: "short", day: "numeric", timeZone: config.timezone,
  });
  const timeFmt = new Intl.DateTimeFormat("en-US", {
    weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", timeZone: config.timezone,
  });
  const fmt = (a: Assignment) =>
    !a.dueAt ? "—" : (a.allDay ? dateFmt : timeFmt).format(new Date(a.dueAt));

  for (const [bucket, list] of groups) {
    console.log(`  ${bucket.toUpperCase()}`);
    for (const a of list) {
      const when = fmt(a);
      const mark = a.submitted ? "✓" : " ";
      const src = a.source.padEnd(10);
      console.log(`   ${mark} ${when.padEnd(24)} ${src} ${a.course} — ${a.title}`);
    }
    console.log("");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
