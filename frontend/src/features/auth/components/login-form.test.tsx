import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-error";
import { renderWithProviders } from "@/testing/test-utils";

import { LoginForm } from "./login-form";

const login = vi.fn();
vi.mock("@/lib/auth", async () => {
  const { useMutation } = await import("@tanstack/react-query");
  return { useLogin: () => useMutation({ mutationFn: (values: unknown) => login(values) }) };
});

describe("LoginForm", () => {
  it("asks for both fields", async () => {
    renderWithProviders(<LoginForm onSuccess={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));
    expect(await screen.findByText("Enter your username")).toBeInTheDocument();
    expect(screen.getByText("Enter your password")).toBeInTheDocument();
  });

  it("shows a clear message for a wrong password", async () => {
    login.mockRejectedValueOnce(new ApiError(401, "no_active_account", "No active account"));
    renderWithProviders(<LoginForm onSuccess={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("Username"), "admin");
    await userEvent.type(screen.getByLabelText("Password"), "wrong");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong username or password.");
  });

  it("calls onSuccess after logging in", async () => {
    login.mockResolvedValueOnce({ id: 1, username: "admin", email: "" });
    const onSuccess = vi.fn();
    renderWithProviders(<LoginForm onSuccess={onSuccess} />);
    await userEvent.type(screen.getByLabelText("Username"), "admin");
    await userEvent.type(screen.getByLabelText("Password"), "secret");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(login).toHaveBeenLastCalledWith({ username: "admin", password: "secret" });
  });
});
