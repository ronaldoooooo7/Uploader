import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import type { Page } from "@/types/api";

import type { Sensitivity } from "../utils/sensitivity";

const endpoint = "/offline-technology-properties/";
export const propertyQueryKey = ["offline-technology-properties"] as const;

export interface PropertyFields {
  pattern: string;
  technology: string;
  sensitivity: Sensitivity;
}

export interface TechnologyProperty extends PropertyFields {
  id: number;
}

export function useTechnologyProperties(params: URLSearchParams) {
  return useQuery({
    queryKey: [...propertyQueryKey, params.toString()],
    queryFn: async () => (await api.get<Page<TechnologyProperty>>(endpoint, { params })).data,
    placeholderData: keepPreviousData,
  });
}

export async function saveTechnologyProperty(values: PropertyFields, id?: number) {
  if (id === undefined) await api.post(endpoint, values);
  else await api.patch(`${endpoint}${id}/`, values);
}

export async function deleteTechnologyProperty(id: number) {
  await api.delete(`${endpoint}${id}/`);
}

export async function importTechnologyProperties(file: File) {
  const form = new FormData();
  form.append("file", file);
  const { data } = await api.post<{ total: number; inserted: number; duplicates: number }>(
    `${endpoint}import/`,
    form,
  );
  return data;
}

export function useTechnologySuggestions(field: "pattern" | "technology", query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: [...propertyQueryKey, "suggestions", field, q],
    queryFn: async ({ signal }) =>
      (await api.get<{ suggestions: string[] }>(`${endpoint}suggestions/`, { params: { field, q }, signal }))
        .data.suggestions,
    enabled: q.length > 0,
    staleTime: 30_000,
  });
}
