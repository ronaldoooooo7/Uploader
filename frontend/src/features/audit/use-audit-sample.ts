import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { api } from "@/lib/api-client";
import { useUser } from "@/lib/auth";
import { consoleOptions } from "./api/get-console";
import type { ConsoleData, Target, Subdomain } from "./inventory";

export type Enrichment = Pick<Target, "business" | "company" | "nationality" | "language">;
export type SubEdit = Partial<Pick<Subdomain, "loginPage" | "sensitivity" | "technologies">>;

const storageKey = "audit_console_tracked_profiles_v1";
const defaultTracked = [
  "shopnova.com",
  "cloudforge.io",
  "novamed-clinic.de",
  "edge-vpn-cluster.net",
  "quantumbank.ch",
];
const empty: ConsoleData = { source: "sample", targets: [], audits: [], records: [], comments: {} };

function loadTracked() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    return Array.isArray(saved)
      ? saved.filter((item): item is string => typeof item === "string")
      : defaultTracked;
  } catch {
    return defaultTracked;
  }
}

export function useAuditSample(enabled = true) {
  const client = useQueryClient();
  const user = useUser().data;
  const userId = user?.id;
  const options = consoleOptions(userId);
  const query = useQuery({ ...options, enabled: enabled && options.enabled });
  const { data: tracked } = useQuery({
    queryKey: ["audit-tracked-profiles"],
    queryFn: loadTracked,
    initialData: loadTracked,
    staleTime: Infinity,
  });
  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey: consoleOptions(userId).queryKey });
    void client.invalidateQueries({ queryKey: ["audit-records", userId] });
    void client.invalidateQueries({ queryKey: ["audit-metadata-summary", userId] });
    void client.invalidateQueries({ queryKey: ["audit-page", userId] });
  }, [client, userId]);
  const data = query.data ?? empty;
  return {
    refresh,
    data,
    isPending: query.isPending,
    isError: query.isError,
    tracked: tracked.filter((domain) => data.audits.some((job) => job.target === domain)),
    isAdmin: Boolean(user?.is_superuser),
    setTracked: (domains: string[]) => {
      if (!user?.is_superuser) return;
      const allowed = [...new Set(domains)].filter((domain) =>
        data.audits.some((job) => job.target === domain),
      );
      try {
        localStorage.setItem(storageKey, JSON.stringify(allowed));
      } catch {
        // Keep the updated preferences for the current session.
      }
      client.setQueryData(["audit-tracked-profiles"], allowed);
    },
    editTarget: async (domain: string, fields: Enrichment) => {
      await api.patch("/audit/targets/" + encodeURIComponent(domain) + "/enrichment/", fields);
      await client.invalidateQueries({ queryKey: ["audit-target", userId, domain] });
      refresh();
    },
    editSubdomain: (hostname: string, patch: SubEdit) =>
      api.patch(
        "/audit/subdomains/" +
          encodeURIComponent(hostname) +
          (patch.technologies ? "/technologies/" : "/login-page/"),
        patch,
      ),
  };
}
