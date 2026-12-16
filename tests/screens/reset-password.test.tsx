// @vitest-environment jsdom
// SPEC screens §17 (reset password)
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ResetPasswordPage from "@/app/reset-password/page";
import { router } from "./helpers/navigation-mock";

vi.mock("next/navigation", () => import("./helpers/navigation-mock"));
const updateUser = vi.fn();
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { updateUser } }) }));

beforeEach(() => {
  updateUser.mockReset();
  router.replace.mockReset();
  router.refresh.mockReset();
});

async function fill(a: string, b: string) {
  const user = userEvent.setup();
  render(<ResetPasswordPage />);
  await user.type(screen.getByPlaceholderText("New password"), a);
  await user.type(screen.getByPlaceholderText("New password again"), b);
  await user.click(screen.getByRole("button", { name: "Save new password" }));
}

describe("SCR-17 reset password", () => {
  it("SCR-17.1 two required password fields of at least 6 characters, and a home link", () => {
    render(<ResetPasswordPage />);
    expect(screen.getByText("Choose a new password.")).toBeInTheDocument();
    for (const ph of ["New password", "New password again"]) {
      const input = screen.getByPlaceholderText(ph) as HTMLInputElement;
      expect(input).toBeRequired();
      expect(input.type).toBe("password");
      expect(input.minLength).toBe(6);
      expect(input.autocomplete).toBe("new-password");
    }
    expect(screen.getByRole("link", { name: "afishionado home" })).toHaveAttribute("href", "/");
  });

  it("SCR-17.2 mismatched passwords show an error and do not call Supabase", async () => {
    await fill("secret1", "secret2");
    expect(screen.getByText("Those passwords don't match.")).toBeInTheDocument();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("SCR-17.3 on success updates the password and goes to the diary", async () => {
    updateUser.mockResolvedValue({ error: null });
    await fill("secret1", "secret1");
    expect(updateUser).toHaveBeenCalledWith({ password: "secret1" });
    expect(router.replace).toHaveBeenCalledWith("/");
    expect(router.refresh).toHaveBeenCalled();
  });

  it("SCR-17.4 a Supabase error is shown and the button is re-enabled", async () => {
    updateUser.mockResolvedValue({ error: { message: "Password is too weak" } });
    await fill("secret1", "secret1");
    expect(await screen.findByText("Password is too weak")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save new password" })).toBeEnabled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("SCR-17.5 shows 'One moment…' and disables the button while saving", async () => {
    let resolve!: (v: { error: null }) => void;
    updateUser.mockReturnValue(new Promise((r) => (resolve = r)));
    await fill("secret1", "secret1");
    expect(screen.getByRole("button", { name: "One moment…" })).toBeDisabled();
    resolve({ error: null });
    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  });
});
