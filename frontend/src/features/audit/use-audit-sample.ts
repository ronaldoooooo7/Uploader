import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useUser } from "@/lib/auth";
import { inventory, type Inventory, type Target, type Subdomain } from "./inventory";

export type Enrichment = Pick<Target, "business" | "company" | "nationality" | "language">;
export type SubEdit = Partial<Pick<Subdomain, "loginPage" | "sensitivity" | "technologies">>;
type Edits = { metadata: Record<string, Enrichment>; subdomains: Record<string, SubEdit>; tracked: string[] };
const defaultEdits: Edits = {
  metadata: {},
  subdomains: {},
  tracked: ["shopnova.com", "cloudforge.io", "novamed-clinic.de", "edge-vpn-cluster.net", "quantumbank.ch"],
};

function applyEdits(edits: Edits, previous: Inventory = inventory): Inventory {
  const targets = inventory.targets.map((t) => {
    const subdomains = t.subdomains.map((s) => ({ ...s, ...edits.subdomains[s.subdomain] }));
    const changes = edits.metadata[t.domain];
    let technologies = t.technologies;
    if (subdomains.some((s) => edits.subdomains[s.subdomain]?.technologies)) {
      const counts = new Map<string, Target["technologies"][number]>();
      for (const s of subdomains)
        for (const tech of s.technologies) {
          const key = JSON.stringify([tech.category, tech.name, tech.version]);
          const old = counts.get(key);
          counts.set(key, { ...tech, count: (old?.count ?? 0) + 1 });
        }
      technologies = [...counts.values()];
    }
    return {
      ...t,
      ...changes,
      enriched: changes ? Object.values(changes).some(Boolean) : t.enriched,
      subdomains,
      technologies,
      loginPages: subdomains.map((s) => s.loginPage).filter(Boolean),
    };
  });
  const records = previous.records.map((r) => ({
    ...r,
    url: edits.subdomains[r.subdomain]?.loginPage || r.url,
    sensitivity: edits.subdomains[r.subdomain]?.sensitivity || r.sensitivity,
  }));
  const audits = previous.audits.map((j) => ({
    ...j,
    loginPage: edits.subdomains[j.subdomain]?.loginPage || j.loginPage,
    sensitivity: edits.subdomains[j.subdomain]?.sensitivity || j.sensitivity,
  }));
  return { ...inventory, targets, records, audits };
}

export function useAuditSample() {
  const client = useQueryClient();
  const user = useUser().data;
  const key = ["sample-inventory", user?.id];
  const storageKey = "uploader.audit.sample.v1." + user?.id;
  const load = () => {
    let tracked = defaultEdits.tracked;
    try {
      const shared = JSON.parse(localStorage.getItem("uploader.audit.sample.tracked") ?? "null");
      if (Array.isArray(shared))
        tracked = shared.filter(
          (v): v is string => typeof v === "string" && inventory.audits.some((j) => j.target === v),
        );

      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Edits | null;
      if (saved?.metadata && saved.subdomains && Array.isArray(saved.tracked)) {
        return { edits: { ...saved, tracked }, data: applyEdits(saved) };
      }
    } catch {
      /* An unavailable or invalid local fixture falls back to its seed. */
    }
    const edits = { ...defaultEdits, tracked };
    return { edits, data: inventory };
  };
  const cache = useQuery({ queryKey: key, queryFn: load, initialData: load, staleTime: Infinity }).data;
  const update = (fn: (edits: Edits) => Edits) => {
    client.setQueryData(key, (old: typeof cache = cache) => {
      const edits = fn(old.edits);
      try {
        localStorage.setItem(storageKey, JSON.stringify(edits));
      } catch {
        /* Keep the current browser session usable. */
      }
      return { edits, data: applyEdits(edits, old.data) };
    });
  };
  const userId = user?.id;
  const refresh = useCallback(() => {
    client.setQueryData(
      ["sample-inventory", userId],
      (old: typeof cache | undefined) => old && { ...old, data: advanceSample(old.data) },
    );
  }, [client, userId]);
  return {
    refresh,
    data: cache.data,
    tracked: cache.edits.tracked,
    isAdmin: !!user?.is_superuser,
    setTracked: (tracked: string[]) => {
      if (!user?.is_superuser) return;
      try {
        localStorage.setItem("uploader.audit.sample.tracked", JSON.stringify(tracked));
      } catch {
        /* Fall back to in-session preferences. */
      }
      update((e) => ({ ...e, tracked }));
    },
    editTarget: (domain: string, fields: Enrichment) =>
      update((e) => ({ ...e, metadata: { ...e.metadata, [domain]: fields } })),
    editSubdomain: (hostname: string, patch: SubEdit) =>
      update((e) => ({
        ...e,
        subdomains: { ...e.subdomains, [hostname]: { ...e.subdomains[hostname], ...patch } },
      })),
  };
}

// Simulate the reference timer entirely from the fixture; each interval consumes at most two
// sample rows per running job. The same initial rows produce the same sequence of outcomes.
export function advanceSample(data: Inventory): Inventory {
  const stamp = new Date(
    Math.max(
      ...data.records.map((r) => Date.parse(r.validatedAt ?? r.discoveredAt)),
      ...data.audits.map((j) => Date.parse(j.endedAt ?? j.startedAt ?? j.createdAt)),
    ) + 60000,
  ).toISOString();
  const records = data.records.map((r) => ({ ...r }));
  const audits = data.audits.map((j) => ({ ...j, screenshots: [...j.screenshots] }));
  for (const job of audits.filter((j) => j.stage === "running")) {
    const pending = records.filter(
      (r) => r.target === job.target && r.url === job.loginPage && r.status === "untried",
    );
    for (const r of pending.slice(0, 2)) {
      r.status = Number(r.id.replace(/\D/g, "")) % 4 === 0 ? "valid" : "invalid";
      r.validatedAt = stamp;
      if (r.status === "valid" && job.screenshots.length < 3) {
        job.screenshots.push({ id: "SIM-" + r.id, username: r.username, capturedAt: stamp });
      }
    }
    if (pending.length <= 2) {
      job.stage = "done";
      job.endedAt = stamp;
    }
  }
  if (audits.filter((j) => j.stage === "running").length < 5) {
    const next = audits
      .filter((j) => j.stage === "queued")
      .sort((a, b) => b.priority - a.priority || a.createdAt.localeCompare(b.createdAt))[0];
    if (next) {
      next.stage = "running";
      next.startedAt = stamp;
    }
  }
  return { ...data, records, audits };
}
