import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "@/lib/api-client";
import { authTokens } from "@/lib/auth-tokens";
import { renderWithProviders } from "@/testing/test-utils";

import { LoginRoute } from "../auth/login";
import { PasswordRoute } from "../auth/password";
import { ProfileRoute } from "./profile";
import { AppRoot } from "./root";
import { UsersRoute } from "./users";

const account = { id: 7, username: "alex", email: "", is_superuser: false, force_password_change: false };
// The sidebar console query now runs on every authenticated page.
const consoleData = {
  source: "sample",
  targets: [],
  audits: [],
  records: [],
  comments: {},
  counts: { targets: 0, records: 0, jobs: 0, stages: {} },
};
const withConsole = (path: string, fallback: unknown) =>
  path === "/audit/console/" ? consoleData : fallback;

function History() {
  const location = useLocation();
  return <p>History view {location.search}</p>;
}

function visit(route: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/login" element={<LoginRoute />} />
      <Route path="/change-password" element={<PasswordRoute />} />
      <Route element={<AppRoot />}>
        <Route path="/" element={<History />} />
        <Route path="/profile" element={<ProfileRoute />} />
        <Route path="/users" element={<UsersRoute />} />
      </Route>
    </Routes>,
    { route },
  );
}

afterEach(() => vi.restoreAllMocks());

it("returns a signed-out visitor to the requested filter and page after login", async () => {
  const post = vi
    .spyOn(api, "post")
    .mockResolvedValue({ data: { access: "new-access", refresh: "new-refresh" } });
  vi.spyOn(api, "get").mockImplementation(async (path) => ({ data: withConsole(path, account) }));
  visit("/?name=report&page=3");
  fireEvent.change(await screen.findByLabelText("Username"), { target: { value: "alex" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "fixture" } });
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
  expect(await screen.findByText("History view ?name=report&page=3")).toBeInTheDocument();
  expect(post).toHaveBeenCalledWith(
    "/auth/token/",
    { username: "alex", password: "fixture" },
    { skipAuth: true },
  );
  expect(authTokens.access()).toBe("new-access");
});

it("filters the user directory on Apply and confirms reactivation of the selected account", async () => {
  authTokens.set("access", "refresh");
  const admin = { ...account, is_superuser: true, is_active: true };
  let member = { ...account, username: "sam", id: 9, is_active: false };
  const get = vi.spyOn(api, "get").mockImplementation(async (path) => ({
    data:
      path === "/audit/console/"
        ? consoleData
        : path === "/auth/me/"
          ? admin
          : { count: 1, results: [member] },
  }));
  const patch = vi.spyOn(api, "patch").mockImplementation(async () => {
    member = { ...member, is_active: true };
    return { data: member };
  });
  visit("/users");
  const name = await screen.findByLabelText("Filter by name");
  fireEvent.change(name, { target: { value: " sam " } });
  const filters = () =>
    get.mock.calls.filter(([url]) => url === "/auth/users/").map(([, config]) => config?.params?.toString());
  expect(filters()).toEqual([""]);
  fireEvent.click(screen.getByText("Apply"));
  await waitFor(() => expect(filters()).toContain("name=sam"));
  fireEvent.click(await screen.findByRole("button", { name: "Activate" }));
  expect(patch).not.toHaveBeenCalled();
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Activate" }));
  await waitFor(() =>
    expect(patch).toHaveBeenCalledWith("/auth/users/9/", { is_active: true }, { params: undefined }),
  );
  expect(await screen.findByRole("button", { name: "Deactivate" })).toBeInTheDocument();
});

it("opens the profile from the header, keeps a failed edit for retry, and can clear email", async () => {
  authTokens.set("access", "refresh");
  vi.spyOn(api, "get").mockImplementation(async (path) => ({ data: withConsole(path, account) }));
  const save = vi
    .spyOn(api, "patch")
    .mockRejectedValueOnce(new Error("Email service unavailable"))
    .mockResolvedValueOnce({ data: { ...account, email: "new@example.org" } })
    .mockResolvedValueOnce({ data: account });
  visit("/");
  fireEvent.click(await screen.findByRole("link", { name: "alex" }));
  expect(await screen.findByText("No email address")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Change password/ })).toHaveAttribute("href", "/change-password");
  fireEvent.click(screen.getByRole("button", { name: /Add email/ }));
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "new@example.org" } });
  fireEvent.click(screen.getByText("Save email"));
  expect(await screen.findByText("Email service unavailable")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Save email"));
  expect(await screen.findByText("new@example.org")).toBeInTheDocument();
  expect(save).toHaveBeenCalledWith("/auth/me/", { email: "new@example.org" });
  fireEvent.click(screen.getByRole("button", { name: /Edit email/ }));
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "" } });
  fireEvent.click(screen.getByText("Save email"));
  expect(await screen.findByText("No email address")).toBeInTheDocument();
  expect(save).toHaveBeenLastCalledWith("/auth/me/", { email: "" });
});

it("forces first login through password confirmation and clears the session on success", async () => {
  authTokens.set("old-access", "old-refresh");
  vi.spyOn(api, "get").mockImplementation(async (path) => ({
    data: withConsole(path, { ...account, force_password_change: true }),
  }));
  const change = vi.spyOn(api, "post").mockResolvedValue({ data: null });
  visit("/users");
  expect(await screen.findByText("Set a new password to continue.")).toBeInTheDocument();
  const field = (name: string, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  field("Current password", "initial");
  field("New password", "next-password");
  field("Confirm new password", "different");
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  expect(await screen.findByText("Passwords must match.")).toBeInTheDocument();
  expect(change).not.toHaveBeenCalled();
  field("Confirm new password", "next-password");
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  expect(await screen.findByText("Password updated. Sign in again.")).toBeVisible();
  expect(change).toHaveBeenCalledWith("/auth/password/", {
    current_password: "initial",
    password: "next-password",
  });
  expect(authTokens.access()).toBeFalsy();
  expect(authTokens.refresh()).toBeFalsy();
});

it("shows the login notice only after a voluntary password change succeeds", async () => {
  authTokens.set("old-access", "old-refresh");
  vi.spyOn(api, "get").mockImplementation(async (path) => ({ data: withConsole(path, account) }));
  vi.spyOn(api, "post")
    .mockRejectedValueOnce(new Error("Incorrect current password"))
    .mockResolvedValueOnce({ data: null });
  visit("/profile");
  fireEvent.click(await screen.findByRole("link", { name: /Change password/ }));
  for (const [label, value] of [
    ["Current password", "incorrect"],
    ["New password", "new-password"],
    ["Confirm new password", "new-password"],
  ]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  expect(await screen.findByText("Incorrect current password")).toBeInTheDocument();
  expect(authTokens.access()).toBe("old-access");
  expect(screen.queryByText("Password updated. Sign in again.")).toBeNull();
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "correct" } });
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  expect(await screen.findByText("Password updated. Sign in again.")).toBeVisible();
  expect(authTokens.access()).toBeFalsy();
  expect(authTokens.refresh()).toBeFalsy();
});

it("recovers from a failed profile lookup and redirects a regular user away from Users", async () => {
  authTokens.set("access", "refresh");
  let failedMe = false;
  vi.spyOn(api, "get").mockImplementation(async (path) => {
    if (path === "/audit/console/") return { data: consoleData };
    if (path === "/auth/me/" && !failedMe) {
      failedMe = true;
      throw new Error("Unavailable");
    }
    return { data: account };
  });
  visit("/users");
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByText(/History view/)).toBeInTheDocument();
  expect(screen.queryByRole("menuitem", { name: /Users/ })).toBeNull();
  expect(authTokens.access()).toBe("access");
  fireEvent.click(screen.getByRole("button", { name: /Log out/ }));
  expect(await screen.findByText("Sign in to continue")).toBeInTheDocument();
  expect(screen.queryByText("Password updated. Sign in again.")).toBeNull();
  expect(authTokens.access()).toBeFalsy();
});

it("provisions an account and clears the one-time credentials when the dialog closes", async () => {
  authTokens.set("access", "refresh");
  const admin = { ...account, is_superuser: true, is_active: true };
  vi.spyOn(api, "get").mockImplementation(async (path) => ({
    data:
      path === "/audit/console/"
        ? consoleData
        : path === "/auth/me/"
          ? admin
          : { count: 1, results: [admin] },
  }));
  const create = vi
    .spyOn(api, "post")
    .mockResolvedValue({ data: { user: { username: "generated" }, password: "temporary-test-value" } });
  visit("/users");
  const open = await screen.findByRole("button", { name: /Create user/ });
  fireEvent.click(open);
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "Create user" }));
  expect(await dialog.findByText("temporary-test-value")).toBeInTheDocument();
  expect(create).toHaveBeenCalledWith("/auth/users/", expect.any(Object));
  fireEvent.click(dialog.getByText("Done"));
  fireEvent.click(open);
  expect(await screen.findByRole("textbox", { name: "Username" })).toHaveValue("");
  expect(screen.queryByText("temporary-test-value")).toBeNull();
  expect(screen.queryByRole("button", { name: "Deactivate" })).toBeNull();
});
