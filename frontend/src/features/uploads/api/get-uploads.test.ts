import { describe, expect, it, vi } from "vitest";

import { getUploads, type UploadsQuery } from "./get-uploads";

const apiGet = vi.fn();
vi.mock("@/lib/api-client", () => ({ api: { get: (...args: unknown[]) => apiGet(...args) } }));

const BASE: UploadsQuery = {
  page: 1,
  pageSize: 20,
  ordering: "-started",
  name: "",
  tags: [],
  user: "",
  states: [],
  sizeMinMb: null,
  sizeMaxMb: null,
  priorityMin: null,
  priorityMax: null,
  startedAfter: null,
  startedBefore: null,
};

const emptyPage = { data: { count: 0, results: [], next: null, previous: null } };

describe("getUploads query preparation", () => {
  it("normalizes tags: trims each tag, splits embedded commas, drops empty entries", async () => {
    apiGet.mockResolvedValue(emptyPage);
    await getUploads({ ...BASE, tags: ["  a  ", "b,c", "  ", "d"] });
    expect(apiGet).toHaveBeenCalledWith("/uploads/", {
      params: { page: 1, page_size: 20, ordering: "-started", tags: "a,b,c,d" },
    });
  });

  it("omits every empty filter param", async () => {
    apiGet.mockResolvedValue(emptyPage);
    await getUploads({ ...BASE, name: "   ", tags: ["", "  "], user: "  " });
    expect(apiGet).toHaveBeenCalledWith("/uploads/", {
      params: { page: 1, page_size: 20, ordering: "-started" },
    });
  });

  it("sends the full query when everything is set", async () => {
    apiGet.mockResolvedValue(emptyPage);
    await getUploads({
      ...BASE,
      name: "rep",
      tags: ["x"],
      user: "ali",
      states: ["queued", "reading"],
      sizeMinMb: 1,
      sizeMaxMb: 10,
      priorityMin: 2,
      priorityMax: 8,
      startedAfter: "2026-11-01",
      startedBefore: "2026-11-10",
    });
    expect(apiGet).toHaveBeenCalledWith("/uploads/", {
      params: {
        page: 1,
        page_size: 20,
        ordering: "-started",
        name: "rep",
        tags: "x",
        user: "ali",
        state: "queued,reading",
        size_min: 1,
        size_max: 10,
        priority_min: 2,
        priority_max: 8,
        started_after: "2026-11-01",
        started_before: "2026-11-10",
      },
    });
  });
});
