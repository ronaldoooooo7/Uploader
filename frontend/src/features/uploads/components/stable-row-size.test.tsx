import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Upload } from "@/types/api";

import { ReadingStatusCell } from "./reading-status-cell";
import { UploadStatusCell } from "./upload-status-cell";

function upload(overrides: Partial<Upload> = {}): Upload {
  return {
    id: "1",
    display_name: "r.csv",
    original_filename: "r.csv",
    content_type: "text/csv",
    size_bytes: 1024 * 1024,
    tags: [],
    priority: 5,
    state: "read_done",
    state_label: "Read",
    uploaded_bytes: 1024 * 1024,
    progress_percent: 100,
    remaining_bytes: 0,
    upload_speed_bps: null,
    estimated_seconds_left: null,
    part_size: 8 * 1024 * 1024,
    total_parts: 1,
    is_editable: false,
    is_deletable: false,
    created_by: "alice",
    created_at: "2026-11-01T10:00:00Z",
    last_activity_at: "2026-11-01T10:00:00Z",
    uploaded_at: "2026-11-01T10:00:00Z",
    reading_started_at: null,
    read_finished_at: null,
    reader_status_at: null,
    reader_error: "",
    lines_read: null,
    lines_accepted: null,
    requeue_count: 0,
    ...overrides,
  };
}

/** The cell must always reserve its 3 lines (content or a visibility:hidden placeholder),
 * so swapping rows in/out (sort/filter) never changes the row height. */
function expectFixedThreeLines(ui: ReturnType<typeof render>, label: string) {
  const wrapper = ui.container.firstElementChild as HTMLElement;
  expect(wrapper, label).not.toBeNull();
  expect(wrapper.children.length, `${label}: line count`).toBe(3);
}

describe("UploadStatusCell: fixed row size", () => {
  it("keeps all 3 lines for every state (hidden placeholders fill the empty ones)", () => {
    for (const state of ["uploading", "paused", "queued", "reading", "read_done", "expired"] as const) {
      const ui = render(<UploadStatusCell upload={upload({ state, state_label: state })} />);
      expectFixedThreeLines(ui, `state=${state}`);
      ui.unmount();
    }
  });

  it("hides progress and details for finished states, shows them for active ones", () => {
    const active = render(
      <UploadStatusCell upload={upload({ state: "uploading", state_label: "Uploading" })} />,
    );
    expect((active.container.querySelector(".ant-progress") as HTMLElement).style.visibility).toBe("");
    expect((active.container.children[0].children[2] as HTMLElement).style.visibility).toBe("");
    active.unmount();

    const done = render(<UploadStatusCell upload={upload({ state: "read_done", state_label: "Read" })} />);
    const lines = (done.container.firstElementChild as HTMLElement).children;
    expect((lines[1] as HTMLElement).style.visibility).toBe("hidden");
    expect((lines[2] as HTMLElement).style.visibility).toBe("hidden");
    done.unmount();
  });
});

describe("ReadingStatusCell: fixed row size", () => {
  it("keeps all 3 lines for every state, with or without lines read / reader error", () => {
    const cases: Array<[string, Partial<Upload>]> = [
      ["uploading", { state: "uploading", state_label: "Uploading" }],
      ["paused", { state: "paused", state_label: "Paused" }],
      ["expired", { state: "expired", state_label: "Expired" }],
      ["queued", { state: "queued", state_label: "Queued" }],
      [
        "queued+lines",
        { state: "queued", state_label: "Queued", lines_read: 10, lines_accepted: 9, requeue_count: 2 },
      ],
      ["reading+lines", { state: "reading", state_label: "Reading", lines_read: 10, lines_accepted: 8 }],
      ["read_done+lines", { state: "read_done", state_label: "Read", lines_read: 10, lines_accepted: 10 }],
      ["reading+error", { state: "reading", state_label: "Reading", reader_error: "reader down" }],
    ];
    for (const [label, overrides] of cases) {
      const ui = render(<ReadingStatusCell upload={upload(overrides)} />);
      expectFixedThreeLines(ui, label);
      ui.unmount();
    }
  });
});
