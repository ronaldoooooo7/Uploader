import { useState } from "react";
import { useSearchParams } from "react-router-dom";

export const DEFAULT_GRID_ORDERING = "-started";

export interface GridFilters<State extends string = string> {
  name: string;
  states: State[];
  startedAfter: string | null;
  startedBefore: string | null;
}

export function readGridFilters<State extends string>(
  params: URLSearchParams,
  options: { value: State }[],
): GridFilters<State> {
  const states = params.get("state")?.split(",") ?? [];
  return {
    name: params.get("name") ?? "",
    states: options.map(({ value }) => value).filter((value) => states.includes(value)),
    startedAfter: params.get("started_after"),
    startedBefore: params.get("started_before"),
  };
}

export function gridFilterParams(filters: GridFilters) {
  return {
    name: filters.name.trim(),
    state: filters.states.join(","),
    started_after: filters.startedAfter,
    started_before: filters.startedBefore,
  };
}

function positiveInteger(value: string | null, fallback: number) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}

export function useGridQuery() {
  const [params, setParams] = useSearchParams();
  const page = positiveInteger(params.get("page"), 1);
  const pageSize = Math.min(positiveInteger(params.get("page_size"), 20), 100);
  const ordering = params.get("ordering") || DEFAULT_GRID_ORDERING;

  function apply(filters: Record<string, string | number | null>) {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== null && value !== "") next.set(key, String(value));
    }
    if (ordering !== DEFAULT_GRID_ORDERING) next.set("ordering", ordering);
    if (pageSize !== 20) next.set("page_size", String(pageSize));
    setParams(next);
  }

  return {
    params,
    page,
    pageSize,
    ordering,
    apply,
    reset: () => setParams(pageSize === 20 ? {} : { page_size: String(pageSize) }),
    sort: (nextOrdering: string) => {
      if (nextOrdering === ordering) return;
      const next = new URLSearchParams(params);
      next.delete("page");
      if (nextOrdering === DEFAULT_GRID_ORDERING) next.delete("ordering");
      else next.set("ordering", nextOrdering);
      setParams(next);
    },
    paginate: (nextPage: number, nextSize: number) => {
      const next = new URLSearchParams(params);
      next.set("page_size", String(nextSize));
      next.set("page", String(nextSize !== pageSize ? 1 : nextPage));
      setParams(next);
    },
    sortOrderFor: (key: string) =>
      ordering === key ? ("ascend" as const) : ordering === `-${key}` ? ("descend" as const) : null,
  };
}

export function useGridDraft<T>(applied: T) {
  const key = JSON.stringify(applied);
  const [state, setState] = useState({ key, draft: applied });
  if (state.key !== key) {
    setState({ key, draft: applied });
  }
  return [
    state.key === key ? state.draft : applied,
    (update: (current: T) => T) =>
      setState((current) => ({
        key,
        draft: update(current.key === key ? current.draft : applied),
      })),
  ] as const;
}
