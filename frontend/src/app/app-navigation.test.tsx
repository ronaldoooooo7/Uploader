import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { api } from "@/lib/api-client";
import { authTokens } from "@/lib/auth-tokens";
import { AppProvider } from "./provider";

it("boots the real router at a deep link and navigates from an unknown path to the history and catalog", async () => {
  window.history.replaceState(null, "", "/missing-page");
  authTokens.set("access", "refresh");
  const get = vi.spyOn(api, "get").mockImplementation(async (url) => {
    switch (url) {
      case "/auth/me/":
        return { data: { id: 2, username: "alex", is_superuser: false, force_password_change: false } };
      case "/stats/":
        throw new Error("Statistics temporarily unavailable");
      case "/elastic/records/":
        return {
          data: {
            source: "sample",
            columns: [{ key: "event", label: "Event" }],
            count: 1,
            results: [{ event: "Fixture event" }],
          },
        };
      case "/uploads/":
      case "/offline-technology-properties/":
        return { data: { count: 0, results: [] } };
      default:
        throw new Error("Unexpected GET " + url);
    }
  });
  const post = vi.spyOn(api, "post").mockResolvedValue({ data: { result: null } });
  try {
    const { App } = await import("./index");
    render(<App />);
    fireEvent.click(await screen.findByRole("link", { name: "Go to Upload History" }));
    expect(await screen.findByText("Nothing is being read")).toBeInTheDocument();
    const nav = within(screen.getByRole("navigation", { name: "Main" }));
    fireEvent.click(nav.getByText("Elastic Data"));
    expect(await screen.findByText("Fixture event")).toBeInTheDocument();
    fireEvent.click(nav.getByText("Offline technology", { exact: true }));
    expect(await screen.findByRole("button", { name: /Add property/ })).toBeInTheDocument();
    await waitFor(() => expect(window.location.pathname).toBe("/offline-technology-property"));
    expect(post).toHaveBeenCalledWith("/uploads/refresh-reader-status/");
  } finally {
    get.mockRestore();
    post.mockRestore();
    window.history.replaceState(null, "", "/");
  }
}, 15_000);

it("lets the user retry a component render failure", async () => {
  let fail = true;
  function Unstable() {
    if (fail) throw new Error("Render failure fixture");
    return <p>Recovered content</p>;
  }
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    render(
      <AppProvider>
        <Unstable />
      </AppProvider>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Recovered content")).toBeInTheDocument();
  } finally {
    log.mockRestore();
  }
});
