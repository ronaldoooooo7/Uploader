import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "@/lib/api-client";
import { renderWithProviders } from "@/testing/test-utils";

import { TechnologyProperties } from "./technology-properties";

const endpoint = "/offline-technology-properties/";
const row = { id: 11, pattern: "/health", technology: "service", sensitivity: "low" };

afterEach(() => vi.restoreAllMocks());

it("applies each draft filter, sorts on the server, and resets the URL-backed query", async () => {
  const get = vi.spyOn(api, "get").mockResolvedValue({ data: { results: [row], count: 1 } });
  renderWithProviders(<TechnologyProperties />);
  await screen.findByText("/health");
  expect(screen.getByRole("cell", { name: "Low" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Filter by path pattern"), { target: { value: "  Health " } });
  fireEvent.change(screen.getByLabelText("Filter by technology"), { target: { value: "SER" } });
  expect(get).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Apply"));
  const params = () => Object.fromEntries(get.mock.lastCall?.[1]?.params as URLSearchParams);
  await waitFor(() => expect(params()).toEqual({ pattern: "Health", technology: "SER" }));
  fireEvent.click(screen.getByRole("columnheader", { name: /^Technology/ }));
  await waitFor(() =>
    expect(params()).toEqual({ pattern: "Health", technology: "SER", ordering: "technology" }),
  );
  await userEvent.click(screen.getByRole("combobox", { name: "Filter by sensitivity" }));
  await userEvent.click(await screen.findByText("High", { selector: ".ant-select-item-option-content" }));
  fireEvent.click(screen.getByText("Apply"));
  fireEvent.click(screen.getByRole("columnheader", { name: /^Sensitivity/ }));
  await waitFor(() =>
    expect(params()).toEqual({
      pattern: "Health",
      technology: "SER",
      sensitivity: "high",
      ordering: "sensitivity",
    }),
  );
  fireEvent.click(screen.getByText("Reset"));
  await waitFor(() => expect(params()).toEqual({}));
});

it("requests suggestions for both fields and allows correction of a rejected create", async () => {
  const get = vi.spyOn(api, "get").mockImplementation(async (url, options) => ({
    data:
      url === endpoint
        ? { results: [], count: 0 }
        : {
            suggestions:
              (options?.params as { field: string }).field === "pattern" ? ["/health"] : ["service"],
          },
  }));
  const save = vi
    .spyOn(api, "post")
    .mockRejectedValueOnce(new Error("Already exists"))
    .mockResolvedValue({ data: row });
  renderWithProviders(<TechnologyProperties />);
  fireEvent.click(screen.getByRole("button", { name: /Add property/ }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByRole("radio", { name: "Medium" })).toBeChecked();
  const pattern = dialog.getByPlaceholderText("/wp-admin/");
  const tech = dialog.getByPlaceholderText("WordPress");
  fireEvent.change(pattern, { target: { value: "/h" } });
  expect(await screen.findByRole("option", { name: "/health" })).toBeInTheDocument();
  fireEvent.change(tech, { target: { value: "s" } });
  await waitFor(() =>
    expect(get).toHaveBeenCalledWith(
      endpoint + "suggestions/",
      expect.objectContaining({ params: { field: "technology", q: "s" } }),
    ),
  );
  fireEvent.click(dialog.getByText("Save"));
  expect(await dialog.findByText("Already exists")).toBeInTheDocument();
  fireEvent.change(pattern, { target: { value: "/new" } });
  fireEvent.click(dialog.getByText("Save"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(save).toHaveBeenLastCalledWith(endpoint, {
    pattern: "/new",
    technology: "s",
    sensitivity: "medium",
  });
});

it("edits the selected row and returns to the preceding page after deleting its last result", async () => {
  const get = vi.spyOn(api, "get").mockImplementation(async (url) => ({
    data: url === endpoint ? { results: [row], count: 21 } : { suggestions: [] },
  }));
  const update = vi.spyOn(api, "patch").mockResolvedValue({ data: row });
  const remove = vi.spyOn(api, "delete").mockResolvedValue({ data: null });
  renderWithProviders(<TechnologyProperties />, { route: "/?page=2&technology=serv" });
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  const edit = within(screen.getByRole("dialog"));
  expect(edit.getByRole("radio", { name: "Low" })).toBeChecked();
  await userEvent.click(edit.getByRole("radio", { name: "High" }));
  fireEvent.change(edit.getByDisplayValue("service"), { target: { value: "service2" } });
  fireEvent.click(edit.getByText("Save"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(update).toHaveBeenCalledWith(endpoint + "11/", {
    pattern: "/health",
    technology: "service2",
    sensitivity: "high",
  });
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(within(await screen.findByRole("dialog")).getByText("Delete"));
  await waitFor(() => expect(remove).toHaveBeenCalledWith(endpoint + "11/"));
  await waitFor(() =>
    expect(
      get.mock.calls.some(
        ([url, config]) =>
          url === endpoint &&
          config?.params instanceof URLSearchParams &&
          config.params.get("page") === "1" &&
          config.params.get("technology") === "serv",
      ),
    ).toBe(true),
  );
});

it("provides the sample and enforces the CSV size boundary before sending multipart data", async () => {
  vi.spyOn(api, "get").mockResolvedValue({ data: { results: [], count: 0 } });
  const send = vi
    .spyOn(api, "post")
    .mockRejectedValueOnce(new Error("Import unavailable"))
    .mockResolvedValueOnce({ data: { total: 5, inserted: 3, duplicates: 2 } });
  renderWithProviders(<TechnologyProperties />);
  fireEvent.click(screen.getByRole("button", { name: /Import CSV/ }));
  const dialog = screen.getByRole("dialog");
  const sample = within(dialog).getByRole("link", { name: /Sample CSV/ });
  const select = within(dialog).getByRole("button", { name: "Select CSV" });
  expect(sample).toHaveClass("ant-btn-default");
  expect(select).toHaveClass("ant-btn-primary");
  expect(decodeURIComponent(sample.getAttribute("href")!)).toContain(
    "pattern,technology,sensitivity\r\n/wp-admin/,WordPress,high",
  );
  const submit = within(dialog).getByRole("button", { name: "Import" });
  expect(submit).toBeDisabled();
  const input = () => dialog.querySelector<HTMLInputElement>('input[type="file"]')!;
  function csv(size: number) {
    const file = new File(["/health,service"], "records.csv", { type: "text/csv" });
    Object.defineProperty(file, "size", { value: size });
    return file;
  }
  await userEvent.upload(input(), csv(10 * 1024 * 1024 + 1));
  expect(await screen.findByText(/Choose a CSV file/)).toBeInTheDocument();
  expect(submit).toBeDisabled();
  expect(send).not.toHaveBeenCalled();
  await userEvent.upload(input(), csv(10 * 1024 * 1024));
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);
  expect(await screen.findByText("Import unavailable")).toBeInTheDocument();
  fireEvent.click(submit);
  expect(
    await screen.findByText(
      "Processed 5 records: 3 successfully saved to the database, and 2 were duplicates.",
    ),
  ).toBeInTheDocument();
  const [url, form] = send.mock.lastCall!;
  expect(url).toBe(endpoint + "import/");
  expect((form as FormData).get("file")).toHaveProperty("name", "records.csv");
});
