import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "@/lib/api-client";
import { ApiError } from "@/lib/api-error";
import { renderWithProviders } from "@/testing/test-utils";

import { UserRemovalDialog } from "./user-removal-dialog";

const user = {
  id: 8,
  username: "sam",
  email: "",
  is_superuser: false,
  is_active: true,
  force_password_change: false,
  date_joined: "",
  last_login: null,
};

afterEach(() => vi.restoreAllMocks());

it.each(["Delete", "Deactivate"] as const)(
  "asks for acknowledgement if a file starts after the %s preview",
  async (action) => {
    vi.spyOn(api, "get").mockResolvedValue({ data: { active_uploads: 0 } });
    const conflict = new ApiError(409, "active_uploads_require_confirmation", "Confirm", {
      active_uploads: 2,
    });
    const send = action === "Delete" ? vi.spyOn(api, "delete") : vi.spyOn(api, "patch");
    send.mockRejectedValueOnce(conflict).mockResolvedValueOnce({ data: null });
    const done = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn();
    renderWithProviders(<UserRemovalDialog user={user} action={action} onClose={close} onDone={done} />);
    const original = screen.getByRole("button", { name: action });
    await waitFor(() => expect(original).toBeEnabled());
    expect(screen.queryByText(/temporary parts/)).toBeNull();
    fireEvent.click(original);
    expect(await screen.findByText("This user has 2 active uploads")).toBeInTheDocument();
    expect(send.mock.calls[0].at(-1)).toEqual({ params: undefined });
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: action + " and cancel uploads" }));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[1].at(-1)).toEqual({ params: { confirm_active_uploads: true } });
    expect(done).toHaveBeenCalledTimes(1);
  },
);

it("blocks a destructive action after preview failure until a retry has checked active uploads", async () => {
  vi.spyOn(api, "get")
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce({ data: { active_uploads: 1 } });
  const remove = vi.spyOn(api, "delete").mockResolvedValue({ data: null });
  renderWithProviders(<UserRemovalDialog user={user} action="Delete" onClose={vi.fn()} onDone={vi.fn()} />);
  expect(await screen.findByText("Unable to check active uploads")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("This user is uploading a file")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Delete and cancel uploads" })).toBeEnabled();
  expect(remove).not.toHaveBeenCalled();
});
