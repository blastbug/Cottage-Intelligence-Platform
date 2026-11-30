import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/auto-refresh";
import { PageHeader } from "@/components/header";
import { Badge, Card, CardHeader, EmptyState, Table, Td, Th } from "@/components/ui";
import { device, isOwner, readVisits, type Visit, type VisitKind } from "@/lib/visitors";

export const metadata: Metadata = { title: "Visitor log", robots: { index: false, follow: false } };

const REFRESH_SECONDS = 15;
const SHOWN = 500;

const KIND: Record<VisitKind, { label: string; tone: "neutral" | "good" | "warning" | "critical" | "info" }> = {
  open: { label: "Opened link", tone: "info" },
  reopen: { label: "Reopened", tone: "info" },
  signin: { label: "Signed in", tone: "good" },
  wrong: { label: "Wrong password", tone: "critical" },
  view: { label: "Viewed", tone: "neutral" },
  action: { label: "Change", tone: "warning" },
  refused: { label: "Refused", tone: "critical" },
};

// Times are shown in this computer's own time zone: the page is rendered here.
const clock = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const when = (iso: string) => clock.format(new Date(iso));
const countries = new Intl.DisplayNames(["en"], { type: "region" });

function country(code: string | undefined): string {
  if (!code) return "—";
  try {
    return countries.of(code) ?? code;
  } catch {
    return code;
  }
}

const address = (v: Visit) => (v.local ? "This PC" : v.ip);

type Person = { key: string; latest: Visit; first: string; signIns: number; wrong: number; screens: Set<string>; events: number };

/** One row per address, most recently seen first. `visits` is newest first. */
function people(visits: Visit[]): Person[] {
  const byAddress = new Map<string, Person>();
  for (const v of visits) {
    let p = byAddress.get(v.ip);
    if (!p) byAddress.set(v.ip, (p = { key: v.ip, latest: v, first: v.t, signIns: 0, wrong: 0, screens: new Set(), events: 0 }));
    p.first = v.t;
    p.events++;
    if (v.kind === "signin") p.signIns++;
    if (v.kind === "wrong") p.wrong++;
    if (v.kind === "view") p.screens.add(v.what.replace(/^Viewed /, ""));
  }
  return [...byAddress.values()];
}

/**
 * Owner-only: this page exists for a browser on this computer (http://localhost:3001/visitors).
 * Through the public link it answers "not found", signed in or not.
 */
export default async function VisitorsPage({ searchParams }: { searchParams: Promise<{ pc?: string }> }) {
  if (!isOwner(await headers())) notFound();

  const includePc = (await searchParams).pc === "1";
  const all = await readVisits();
  const visits = includePc ? all : all.filter((v) => !v.local);
  const rows = people(visits);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <>
      <AutoRefresh seconds={REFRESH_SECONDS} />
      <PageHeader
        eyebrow="Only you can see this page"
        title="Visitor log"
        description="Who opened the shared link, when, and what they did. This page opens only on this computer; through the public link it does not exist."
        action={
          <Link href={includePc ? "/visitors" : "/visitors?pc=1"} className="text-sm font-semibold text-brand hover:underline">
            {includePc ? "Hide my own activity on this PC" : "Include my own activity on this PC"}
          </Link>
        }
      />

      {!visits.length ? (
        <EmptyState title={includePc ? "Nothing recorded yet" : "No outside visitor yet"}>
          Nobody has opened the public link since recording started. This page checks again every {REFRESH_SECONDS} seconds.
        </EmptyState>
      ) : (
        <div className="space-y-5">
          <Card>
            <CardHeader title="Visitors" description={`One row per internet address · ${rows.length} in total · times in ${zone}`} />
            <Table>
              <thead>
                <tr>
                  <Th>IP address</Th>
                  <Th>Country</Th>
                  <Th>Device</Th>
                  <Th>First seen</Th>
                  <Th>Last seen</Th>
                  <Th className="text-right">Sign-ins</Th>
                  <Th className="text-right">Wrong passwords</Th>
                  <Th>Screens viewed</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.key} className="hover:bg-white/[0.03]">
                    <Td className="tnum font-semibold whitespace-nowrap">{address(p.latest)}</Td>
                    <Td className="whitespace-nowrap text-ink-2">{country(p.latest.country)}</Td>
                    <Td className="whitespace-nowrap text-ink-2" title={p.latest.ua}>{device(p.latest.ua)}</Td>
                    <Td className="tnum whitespace-nowrap text-ink-2">{when(p.first)}</Td>
                    <Td className="tnum whitespace-nowrap">{when(p.latest.t)}</Td>
                    <Td className="tnum text-right">{p.signIns}</Td>
                    <Td className="tnum text-right">{p.wrong}</Td>
                    <Td className="text-xs text-ink-2">{p.screens.size ? [...p.screens].join(", ") : "None: did not get past the sign-in screen"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>

          <Card>
            <CardHeader
              title="Activity"
              description={`Newest first · ${Math.min(visits.length, SHOWN)} of ${visits.length} events · updates every ${REFRESH_SECONDS} seconds`}
            />
            <Table>
              <thead>
                <tr>
                  <Th>Time</Th>
                  <Th>IP address</Th>
                  <Th>Country</Th>
                  <Th>Device</Th>
                  <Th>Type</Th>
                  <Th>What was done</Th>
                </tr>
              </thead>
              <tbody>
                {visits.slice(0, SHOWN).map((v, i) => (
                  <tr key={`${v.t}-${i}`} className="hover:bg-white/[0.03]">
                    <Td className="tnum whitespace-nowrap">{when(v.t)}</Td>
                    <Td className="tnum whitespace-nowrap">{address(v)}</Td>
                    <Td className="whitespace-nowrap text-ink-2">{country(v.country)}</Td>
                    <Td className="whitespace-nowrap text-ink-2" title={v.ua}>{device(v.ua)}</Td>
                    <Td>
                      <Badge tone={KIND[v.kind]?.tone ?? "neutral"}>{KIND[v.kind]?.label ?? v.kind}</Badge>
                    </Td>
                    <Td>{v.what}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </div>
      )}
    </>
  );
}
