import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/testing/test-utils";
import { makeUpload as upload } from "@/testing/upload-fixture";
import type { Upload } from "@/types/api";

import { UploadsTable } from "./uploads-table";

const apiGet = vi.fn();
const apiPost = vi.fn();
const apiDelete = vi.fn();
const abortUploadMock = vi.fn();
vi.mock("@/lib/api-client", () => ({
  api: {
    get: (...args: unknown[]) => apiGet(...args),
    post: (...args: unknown[]) => apiPost(...args),
    delete: (...args: unknown[]) => apiDelete(...args),
  },
}));
vi.mock("../utils/upload-runner", () => ({
  resumeUpload: vi.fn(),
  abortUpload: (...args: unknown[]) => abortUploadMock(...args),
}));
vi.mock("./upload-file-modal", () => ({ UploadFileModal: () => null }));
vi.mock("./edit-upload-modal", () => ({ EditUploadModal: () => null }));

function pageOf(results: Upload[], count = results.length) {
  return { data: { count, results, next: null, previous: null } };
}

/** The `ordering` param of the LAST request (absent param = default = "-started"). */
function lastOrdering(): string {
  const call = apiGet.mock.calls.at(-1)!;
  const params = (call[1] as { params: Record<string, unknown> }).params;
  return (params.ordering as string | undefined) ?? "-started";
}

function lastParams(): Record<string, unknown> {
  return (apiGet.mock.calls.at(-1)![1] as { params: Record<string, unknown> }).params;
}

it("keeps unavailable upload actions visible with explanations", async () => {
  apiGet.mockReset().mockResolvedValue(pageOf([upload({ state: "read_done", is_editable: false })]));
  renderWithProviders(<UploadsTable />);
  expect(await screen.findByRole("columnheader", { name: "Actions" })).toBeVisible();
  expect(await screen.findByRole("button", { name: /Resume/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: /Edit/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: /Delete/ })).toBeDisabled();
  await userEvent.hover(screen.getByLabelText("The file has finished uploading."));
  expect(await screen.findByRole("tooltip")).toHaveTextContent("The file has finished uploading.");
});

it("refreshes Reader status then only the current history query without resetting filters", async () => {
  apiGet.mockReset().mockResolvedValue(pageOf([upload()]));
  let finish!: (value: unknown) => void;
  apiPost.mockReset().mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const onChanged = vi.fn();
  renderWithProviders(<UploadsTable onChanged={onChanged} />, { route: "/?name=report&ordering=size" });
  await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
  const initialParams = { ...lastParams() };
  const button = screen.getByRole("button", { name: /Refresh/ });
  await userEvent.click(button);
  expect(apiPost).toHaveBeenCalledWith("/uploads/refresh-reader-status/");
  expect(apiGet).toHaveBeenCalledTimes(1);
  expect(button).toHaveClass("ant-btn-loading");
  finish({ data: { result: "reading" } });
  await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));
  expect(lastParams()).toEqual(initialParams);
  expect(onChanged).not.toHaveBeenCalled();
  await waitFor(() => expect(button).not.toHaveClass("ant-btn-loading"));
});

it("reloads stored history after a failed Reader refresh and shows the reason", async () => {
  const get = apiGet.mockReset().mockResolvedValue(pageOf([upload()]));
  apiPost.mockReset().mockRejectedValue(new Error("Reader unavailable"));
  const changed = vi.fn();
  renderWithProviders(<UploadsTable onChanged={changed} />, { route: "/?page=2&ordering=-size" });
  await screen.findByText("report.csv");
  fireEvent.click(screen.getByRole("button", { name: /Refresh/ }));
  expect(await screen.findByText("Reader unavailable")).toBeInTheDocument();
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  expect(get.mock.calls[1]).toEqual(get.mock.calls[0]);
  expect(changed).not.toHaveBeenCalled();
});

/** Every sortable column header title. "Upload" uses a lookahead: /^Upload/ would also match
 * "Uploaded by". */
const HEADERS: Record<string, string> = {
  name: "Name",
  size: "Size",
  tags: "Tags",
  priority: "Priority",
  upload: "Upload(?!ed)",
  reading: "Reading",
  user: "Uploaded by",
  started: "Started",
};

/** antd v6 makes the <th> itself the clickable sorter (no inner button). */
const sorterHeader = (column: string) =>
  screen.getByRole("columnheader", { name: new RegExp(`^${HEADERS[column]}`) }) as HTMLTableCellElement;

/**
 * Expected `ordering` after each consecutive click on a column header, starting from the
 * default (-started):
 *  - plain columns cycle ascend -> descend -> (clear = default) -> ascend ...
 *  - Started RESTS at the default ordering (newest first), so it shows "descend" on mount
 *    and its cycle is ascend <-> (clear = default).
 */
const EXPECTED_CLICKS: Record<string, string[]> = {
  name: ["name", "-name", "-started", "name", "-name"],
  size: ["size", "-size", "-started", "size", "-size"],
  tags: ["tags", "-tags", "-started", "tags", "-tags"],
  priority: ["priority", "-priority", "-started", "priority", "-priority"],
  upload: ["state", "-state", "-started", "state", "-state"],
  reading: ["lines", "-lines", "-started", "lines", "-lines"],
  user: ["user", "-user", "-started", "user", "-user"],
  started: ["started", "-started", "started", "-started", "started"],
};

describe("UploadsTable sorting (server-side only)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiGet.mockResolvedValue(pageOf([upload()], 1));
  });

  for (const column of Object.keys(EXPECTED_CLICKS)) {
    it(`cycles ${column} through 5 consecutive clicks without dying`, async () => {
      const user = userEvent.setup();
      renderWithProviders(<UploadsTable />);
      const header = await screen.findByRole("columnheader", { name: new RegExp(`^${HEADERS[column]}`) });
      await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));

      for (const expected of EXPECTED_CLICKS[column]) {
        await user.click(header);
        // this is the regression the owner hit: after a few clicks the column stopped
        // reacting. Each click, no matter how many, must reach the server.
        await vi.waitFor(() => expect(lastOrdering()).toBe(expected));
      }
    });
  }

  it("sorting only changes the ordering param, never the filter params", async () => {
    const user = userEvent.setup();
    renderWithProviders(<UploadsTable />);
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    await user.click(sorterHeader("size"));
    await vi.waitFor(() => expect(lastOrdering()).toBe("size"));
    const params = lastParams();
    expect(params).toEqual({ page: 1, page_size: 20, ordering: "size" }); // no filter keys
  });

  it("sorting one column clears the sort on the other columns", async () => {
    const user = userEvent.setup();
    renderWithProviders(<UploadsTable />);
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    await user.click(sorterHeader("name"));
    await vi.waitFor(() => expect(lastOrdering()).toBe("name"));
    await user.click(sorterHeader("size"));
    await vi.waitFor(() => expect(lastOrdering()).toBe("size"));
    // back to the first column, three times in a row
    for (let i = 0; i < 3; i++) await user.click(sorterHeader("name"));
    await vi.waitFor(() => expect(lastOrdering()).toBe("-started"));
  });
});

describe("UploadsTable filters (draft + explicit Apply)", () => {
  const applyButton = () => screen.getByRole("button", { name: "Apply" });
  // antd prepends the icon's accessible label ("down "/"up ") to the button name
  const toggleButton = () => screen.getByRole("button", { name: /advanced filters/i });
  // Move a slider handle with N key presses. userEvent.keyboard does not reach the rc-slider
  // key handler in jsdom, so a native keyDown on the focused handle is used instead.
  // Arrow keys move one step; PageUp/PageDown move 10% of the range.
  const stepHandle = async (
    user: ReturnType<typeof userEvent.setup>,
    handle: HTMLElement,
    key: "ArrowRight" | "ArrowLeft" | "PageUp" | "PageDown",
    times = 1,
  ) => {
    const keyCode = key === "ArrowRight" ? 39 : key === "ArrowLeft" ? 37 : key === "PageUp" ? 33 : 34;
    await user.click(handle);
    for (let i = 0; i < times; i += 1) {
      fireEvent.keyDown(handle, { key, keyCode });
    }
  };

  beforeEach(() => {
    vi.clearAllMocks();
    apiGet.mockResolvedValue(pageOf([upload()], 1));
  });

  it("typing in the filter bar sends nothing until Apply is clicked", async () => {
    const user = userEvent.setup();
    renderWithProviders(<UploadsTable />);
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));

    await user.type(screen.getByLabelText("Filter by name"), "report");
    await user.type(screen.getByLabelText("Filter by uploader"), "ali");
    expect(apiGet).toHaveBeenCalledTimes(1); // no per-keystroke requests

    await user.click(applyButton());
    await vi.waitFor(() => expect(lastParams().name).toBe("report"));
    expect(lastParams().user).toBe("ali");
    expect(lastParams().page).toBe(1);
  });

  it("Enter in the Name field applies the filters (same as the Apply button)", async () => {
    const user = userEvent.setup();
    renderWithProviders(<UploadsTable />);
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));

    await user.type(screen.getByLabelText("Filter by name"), "report{Enter}");
    await vi.waitFor(() => expect(lastParams().name).toBe("report"));
    expect(lastParams().page).toBe(1);
  });

  it("the Advanced Filters toggle shows and hides the range sliders", async () => {
    const user = userEvent.setup();
    renderWithProviders(<UploadsTable />);
    // collapsed by default: no sliders in the DOM
    expect(screen.queryByRole("slider")).toBeNull();

    await user.click(toggleButton());
    // 2 sliders x 2 handles
    expect(screen.getAllByRole("slider")).toHaveLength(4);

    await user.click(toggleButton());
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("Apply resets the page to 1; Reset clears both the query and the inputs", async () => {
    const user = userEvent.setup();
    const row = upload({ display_name: "page-one.csv" });
    apiGet.mockResolvedValue(pageOf([row, upload()], 42));
    renderWithProviders(<UploadsTable />);
    // wait until the rows (and therefore the pagination items) are actually rendered
    await screen.findByText("page-one.csv");
    // go to page 2
    await user.click(screen.getByRole("button", { name: "Page 2" }));
    await vi.waitFor(() => expect(lastParams().page).toBe(2));
    // type a filter (draft) and apply -> back to page 1 with the param
    await user.type(screen.getByLabelText("Filter by name"), "report");
    await user.click(applyButton());
    await vi.waitFor(() => expect(lastParams().name).toBe("report"));
    expect(lastParams().page).toBe(1);
    // reset clears the applied filter, the draft, and the page
    const reset = screen.getByRole("button", { name: /reset/i });
    expect(reset).toBeEnabled();
    await user.click(reset);
    await vi.waitFor(() => expect(lastParams().name).toBeUndefined());
    expect(lastParams().page).toBe(1);
    expect(reset).toBeDisabled();
    expect(screen.getByLabelText("Filter by name")).toHaveValue("");
  });

  it("moving a range slider in the advanced panel drafts a value, applied only on Apply", async () => {
    const user = userEvent.setup();
    renderWithProviders(<UploadsTable />);
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    await user.click(toggleButton());
    // the four handles, in order: size-min, size-max, priority-min, priority-max
    const [sizeMin, , , priorityMax] = screen.getAllByRole("slider");

    // size min handle to 100 MB (step is 100); priority max handle down to 9
    await stepHandle(user, sizeMin, "ArrowRight", 1);
    await stepHandle(user, priorityMax, "ArrowLeft", 1);

    // still draft: no request yet
    expect(apiGet).toHaveBeenCalledTimes(1);
    await user.click(applyButton());
    await vi.waitFor(() => expect(lastParams().priority_max).toBe(9));
    expect(lastParams().size_min).toBe(100); // slider step is 100 MB
    // the ceiling (right handle untouched) means "no cap": not sent
    expect(lastParams().size_max).toBeUndefined();
  });

  it("sends each filter kind with the right param name (after Apply)", async ({ onTestFinished }) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 15, 12));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const user = userEvent.setup();
    renderWithProviders(<UploadsTable />);
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));

    await user.type(screen.getByLabelText("Filter by name"), "rep");
    // tags: chip multi-select - type and press Enter to add chips
    await user.click(screen.getByLabelText("Filter by tags"));
    await user.keyboard("a,b{Enter}");
    await user.type(screen.getByLabelText("Filter by uploader"), "ali");
    // size / priority range sliders in the advanced panel (handles in DOM order:
    // size-min, size-max, priority-min, priority-max)
    await user.click(toggleButton());
    const [sizeMinHandle, sizeMaxHandle, priorityMinHandle, priorityMaxHandle] =
      screen.getAllByRole("slider");
    await stepHandle(user, sizeMinHandle, "ArrowRight", 5); // 500 MB (step 100)
    await stepHandle(user, sizeMaxHandle, "ArrowLeft", 10); // 999,000 MB
    await stepHandle(user, priorityMinHandle, "ArrowRight", 2); // 2
    await stepHandle(user, priorityMaxHandle, "ArrowLeft"); // 9
    // state multi-select (draft until Apply)
    await user.click(screen.getByRole("combobox", { name: /upload state/i }));
    await user.click(await screen.findByTitle("queued"));
    // date range: open the panel and click the two calendar cells (a RangePicker commits
    // the range on the second cell click; a plain click is used for the cells)
    await user.click(screen.getByPlaceholderText("Start date"));
    const cell = (title: string) => document.querySelector(`td[title="${title}"]`) as HTMLElement;
    await vi.waitFor(
      () => {
        if (!cell("2026-11-01") || !cell("2026-11-10")) throw new Error("not there yet");
      },
      { timeout: 3000 },
    );
    cell("2026-11-01").click();
    await vi.waitFor(
      () => {
        if (!(document.querySelector(".ant-picker-input input") as HTMLInputElement | null)?.value)
          throw new Error("start not set");
      },
      { timeout: 3000 },
    );
    cell("2026-11-10").click();

    // Polls can repeat the initial query while the controls still hold draft values.
    for (const call of apiGet.mock.calls) {
      expect(call).toEqual(["/uploads/", { params: { page: 1, page_size: 20, ordering: "-started" } }]);
    }

    await user.click(applyButton());
    await vi.waitFor(() => expect(lastParams().started_before).toBe("2026-11-10"));
    expect(lastParams()).toEqual({
      page: 1,
      page_size: 20,
      ordering: "-started",
      name: "rep",
      tags: "a,b",
      user: "ali",
      state: "queued",
      size_min: 500,
      size_max: 999000,
      priority_min: 2,
      priority_max: 9,
      started_after: "2026-11-01",
      started_before: "2026-11-10",
    });
  }, 15_000);
});

describe("UploadsTable delete", () => {
  beforeEach(() => {
    apiDelete.mockReset();
    abortUploadMock.mockReset();
  });

  it("enables Delete only for unfinished uploads, confirms, and aborts active job on delete", async () => {
    const active = upload({
      id: "up-active",
      display_name: "big-dump.bin",
      state: "uploading",
      is_editable: true,
      is_deletable: true,
    });
    const waiting = upload({
      id: "up-queued",
      display_name: "done.bin",
      state: "queued",
      is_editable: true,
      is_deletable: false,
    });
    apiGet.mockReset().mockResolvedValue(pageOf([active, waiting]));
    apiDelete.mockRejectedValueOnce(new Error("Storage unavailable")).mockResolvedValueOnce({ data: null });
    const onChanged = vi.fn();

    renderWithProviders(<UploadsTable onChanged={onChanged} />);

    const deleteButtons = await screen.findAllByRole("button", { name: /Delete/ });
    expect(deleteButtons[0]).toBeEnabled();
    expect(deleteButtons[1]).toBeDisabled();

    await userEvent.click(deleteButtons[0]);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Delete unfinished upload")).toBeVisible();
    expect(within(dialog).getByText(/big-dump\.bin/)).toBeVisible();

    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Storage unavailable");
    expect(apiDelete).toHaveBeenCalledWith("/uploads/up-active/");
    expect(abortUploadMock).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(apiDelete).toHaveBeenCalledTimes(2);
    expect(abortUploadMock).toHaveBeenCalledWith("up-active");
    expect(onChanged).toHaveBeenCalledTimes(1);
  });
});
