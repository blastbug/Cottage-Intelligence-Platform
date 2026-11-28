"use client";

import { useState } from "react";
import { Building2, Globe, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { PageHeader } from "@/components/header";
import { Button, Card, CardBody, CardHeader, ErrorNote, Input, Label, Spinner, Status } from "@/components/ui";

export default function SettingsPage() {
  const project = useApi(() => api.project(), []);
  const health = useApi(() => api.health(), []);
  const [name, setName] = useState<string | null>(null);
  const [domain, setDomain] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (project.loading && !project.data) return <Spinner />;
  if (project.error) return <ErrorNote error={project.error} />;
  const p = project.data!;
  const h = health.data;

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      project.setData(await api.updateProject({ name: name ?? p.name, our_domain: domain ?? p.our_domain }));
      setSaved(true);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Settings" description="Your business, the site being optimised, and how the platform collects data." />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader icon={Building2} tone="green" title="Your business" description="Used to recognise you in search results and AI answers" />
          <CardBody className="space-y-4">
            <div>
              <Label htmlFor="pname">Business name</Label>
              <Input id="pname" value={name ?? p.name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="pdomain" hint="Your pages are crawled from here and matched in SERPs">
                Website domain
              </Label>
              <Input id="pdomain" value={domain ?? p.our_domain} onChange={(e) => setDomain(e.target.value)} />
            </div>
            <ErrorNote error={error} />
            <div className="flex items-center gap-3">
              <Button loading={busy} onClick={save}>
                Save changes
              </Button>
              {saved && <Status kind="good" label="Saved" />}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader icon={ShieldCheck} tone="teal" title="Crawling policy" description="How the collector behaves on other people's websites" />
          <CardBody>
            <ul className="space-y-3 text-sm">
              <li className="flex items-start gap-2">
                <Status kind="good" label="" />
                <span>Identifies itself honestly as <code className="text-good-ink">{h?.crawler?.user_agent ?? "CottageGrowthBot"}</code>; no browser spoofing.</span>
              </li>
              <li className="flex items-start gap-2">
                <Status kind="good" label="" />
                <span>Obeys robots.txt and skips sites that refuse automated access (HTTP 401/403/429/503).</span>
              </li>
              <li className="flex items-start gap-2">
                <Status kind="good" label="" />
                <span>
                  Rate-limited: {h?.crawler?.concurrency ?? 4} parallel requests with a {h?.crawler?.delay_seconds ?? 0.3}s delay, capped pages per site.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Status kind="good" label="" />
                <span>Reads public pages only: no logins, forms or personal data.</span>
              </li>
            </ul>
          </CardBody>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader icon={Globe} tone="blue" title="Tracked competitors" description="Managed on the Competitor Analysis page; used as the default for new analyses" />
          <CardBody>
            {p.competitors.length ? (
              <div className="flex flex-wrap gap-2">
                {p.competitors.map((c) => (
                  <span key={c.id} className="rounded-lg border border-border bg-white/[0.03] px-3 py-1.5 text-sm">
                    {c.domain}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-sm text-ink-2">No competitors yet.</p>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
