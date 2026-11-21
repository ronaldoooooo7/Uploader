import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { api } from "@/lib/api-client";
import { renderWithProviders } from "@/testing/test-utils";
import { makeUpload } from "@/testing/upload-fixture";

import { EditUploadModal } from "./edit-upload-modal";

it("preserves the draft after a rejected edit and refreshes history after saving", async () => {
  const upload = makeUpload({ state: "queued", is_editable: true, tags: ["docs"] });
  const save = vi
    .spyOn(api, "patch")
    .mockRejectedValueOnce(new Error("Cannot save yet"))
    .mockResolvedValueOnce({ data: upload });
  const close = vi.fn();
  try {
    const { queryClient } = renderWithProviders(<EditUploadModal upload={upload} onClose={close} />);
    queryClient.setQueryData(["uploads", "filtered"], { results: [upload] });
    const name = screen.getByLabelText("Name");
    expect(name).toHaveValue(upload.display_name);
    fireEvent.change(name, { target: { value: " updated name " } });
    fireEvent.click(screen.getByText("Save"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Cannot save yet");
    expect(close).not.toHaveBeenCalled();
    expect(name).toHaveValue(" updated name ");
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenLastCalledWith(`/uploads/${upload.id}/`, {
      display_name: "updated name",
      tags: ["docs"],
      priority: upload.priority,
    });
    expect(queryClient.getQueryState(["uploads", "filtered"])?.isInvalidated).toBe(true);
  } finally {
    save.mockRestore();
  }
});
