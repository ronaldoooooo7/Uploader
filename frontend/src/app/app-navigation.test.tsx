import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { api } from "@/lib/api-client";
import { authTokens } from "@/lib/auth-tokens";
import { AppProvider } from "./provider";

it("navigates from upload history to the four audit pages as a regular user", async () => {
  window.history.replaceState(null, "", "/missing-page");
  authTokens.set("access", "refresh");
  const target = {
    domain: "shopnova.com",
    suffix: ".com",
    enriched: false,
    business: null,
    company: null,
    nationality: null,
    language: null,
    discoveredAt: null,
    technologies: [],
    subdomains: [],
    loginPages: ["https://shopnova.com/login"],
  };
  const get = vi.spyOn(api, "get").mockImplementation(async (url) => {
    switch (url) {
      case "/auth/me/":
        return { data: { id: 2, username: "alex", is_superuser: false, force_password_change: false } };
      case "/stats/":
        throw new Error("Statistics temporarily unavailable");
      case "/audit/console/":
        return {
          data: {
            source: "sample",
            records: [],
            audits: [],
            comments: {},
            targets: [
              {
                domain: "shopnova.com",
                suffix: ".com",
                enriched: false,
                business: null,
                company: null,
                nationality: null,
                language: null,
                discoveredAt: null,
                technologies: [],
                loginPages: ["https://shopnova.com/login"],
                subdomains: [
                  {
                    subdomain: "shopnova.com",
                    loginPage: "https://shopnova.com/login",
                    sensitivity: "Medium",
                    technologies: [],
                  },
                ],
              },
            ],
          },
        };
      case "/audit/records/":
      case "/audit/jobs/":
        return { data: { source: "sample", count: 0, results: [] } };
      case "/audit/targets/":
        return { data: { count: 1, results: [target] } };
      case "/audit/targets/shopnova.com/":
        return {
          data: {
            audits: [],
            target: {
              domain: "shopnova.com",
              suffix: ".com",
              enriched: false,
              business: null,
              company: null,
              nationality: null,
              language: null,
              discoveredAt: null,
              technologies: [],
              subdomains: [],
              loginPages: [],
            },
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
    expect(nav.queryByText("Elastic Data")).not.toBeInTheDocument();
    expect(nav.queryByText("Offline technology")).not.toBeInTheDocument();
    expect(post).toHaveBeenCalledWith("/uploads/refresh-reader-status/");
    expect(nav.getByText("Data management")).toBeInTheDocument();
    expect(nav.getByText("Audit management")).toBeInTheDocument();
    expect(nav.queryByText("Administration")).not.toBeInTheDocument();
    fireEvent.click(nav.getByText("System Overview"));
    const drill = await screen.findByText("Valid credentials", { selector: "a" }, { timeout: 8000 });
    fireEvent.click(drill);
    expect(
      await screen.findByText("Credential Records", { selector: "h1" }, { timeout: 8000 }),
    ).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get("status")).toBe("valid");
    const snapshotRequests = () => get.mock.calls.filter(([url]) => url === "/audit/console/").length;
    const beforeTargets = snapshotRequests();
    fireEvent.click(nav.getByText("Target List"));
    await screen.findByText("Target inventory", {}, { timeout: 8000 });
    fireEvent.change(screen.getByRole("textbox", { name: "Search" }), { target: { value: "shopnova" } });
    expect(new URLSearchParams(window.location.search).has("q")).toBe(false);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Search" }), { key: "Enter", code: "Enter" });
    expect(new URLSearchParams(window.location.search).get("q")).toBe("shopnova");
    fireEvent.click(screen.getByRole("button", { name: "Column Filters" }));
    const domainFilter = await screen.findByRole("textbox", { name: "Filter Target (domain)" });
    fireEvent.change(domainFilter, { target: { value: "shopnova.com" } });
    expect(new URLSearchParams(window.location.search).has("column.Target (domain)")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(new URLSearchParams(window.location.search).get("column.Target (domain)")).toBe("shopnova.com");
    const targetLink = (await screen.findAllByRole("link", { name: "shopnova.com" }))[0];
    expect(snapshotRequests()).toBe(beforeTargets);
    fireEvent.click(targetLink);
    expect(
      await screen.findByRole("heading", { name: "Target Profile", level: 1 }, { timeout: 8000 }),
    ).toBeInTheDocument();
    fireEvent.click(nav.getByText("Audit Monitor"));
    expect(
      await screen.findByRole("heading", { name: "Audit Monitor", level: 1 }, { timeout: 8000 }),
    ).toBeInTheDocument();
    expect(document.querySelector("iframe")).toBeNull();
  } finally {
    get.mockRestore();
    post.mockRestore();
    window.history.replaceState(null, "", "/");
  }
}, 45_000);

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
