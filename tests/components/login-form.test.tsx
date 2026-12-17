// @vitest-environment jsdom
// SPEC components §10 — LoginForm (sign in, sign up, reset password).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
const params = vi.hoisted(() => ({ value: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, useSearchParams: () => params.value }));

const auth = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth }) }));

import { LoginForm } from "@/components/LoginForm";

const ORIGIN = window.location.origin;

beforeEach(() => {
  params.value = new URLSearchParams();
  router.replace.mockReset();
  router.refresh.mockReset();
  auth.signInWithPassword.mockReset().mockResolvedValue({ error: null });
  auth.signUp.mockReset().mockResolvedValue({ data: { session: { access_token: "t" } }, error: null });
  auth.resetPasswordForEmail.mockReset().mockResolvedValue({ error: null });
});

const email = () => screen.getByPlaceholderText("Email");
const password = () => screen.queryByPlaceholderText("Password");
const submit = () => screen.getAllByRole("button")[0];

async function signIn(user: ReturnType<typeof userEvent.setup>) {
  await user.type(email(), "a@b.co");
  await user.type(password()!, "secret1");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("modes", () => {
  it("UI-10.1 starts in sign-in mode with email and password", () => {
    render(<LoginForm />);
    expect(screen.getByRole("link", { name: "afishionado home" })).toHaveAttribute("href", "/");
    expect(screen.getByText("Your tinned fish tasting diary.")).toBeInTheDocument();
    expect(email()).toHaveAttribute("type", "email");
    expect(email()).toBeRequired();
    expect(password()).toHaveAttribute("type", "password");
    expect(password()).toBeRequired();
    expect(password()).toHaveAttribute("minLength", "6");
    expect(password()).toHaveAttribute("autoComplete", "current-password");
    expect(screen.queryByPlaceholderText("Your name")).not.toBeInTheDocument();
    expect(submit()).toHaveTextContent("Sign in");
    expect(screen.getByRole("button", { name: "New here? Create an account" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Forgot your password?" })).toBeInTheDocument();
  });

  it("UI-10.1 ?mode=signup starts in sign-up mode with a name field, terms and privacy links", () => {
    params.value = new URLSearchParams("mode=signup");
    render(<LoginForm />);
    expect(screen.getByPlaceholderText("Your name")).toBeInTheDocument();
    expect(password()).toHaveAttribute("autoComplete", "new-password");
    expect(submit()).toHaveTextContent("Create account");
    expect(screen.getByRole("link", { name: "terms" })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: "privacy policy" })).toHaveAttribute("href", "/privacy");
    expect(screen.queryByRole("button", { name: "Forgot your password?" })).not.toBeInTheDocument();
  });

  it("UI-10.2 the switch button toggles sign in ↔ sign up; forgot-password hides the password and goes back", async () => {
    const user = userEvent.setup();
    render(<LoginForm />);
    await user.click(screen.getByRole("button", { name: "New here? Create an account" }));
    expect(submit()).toHaveTextContent("Create account");
    await user.click(screen.getByRole("button", { name: "Already have an account? Sign in" }));
    expect(submit()).toHaveTextContent("Sign in");
    await user.click(screen.getByRole("button", { name: "Forgot your password?" }));
    expect(submit()).toHaveTextContent("Send reset link");
    expect(password()).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Forgot your password?" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(submit()).toHaveTextContent("Sign in");
  });

  it("UI-10.2 switching modes clears the current message", async () => {
    const user = userEvent.setup();
    auth.signInWithPassword.mockResolvedValue({ error: { message: "Invalid login credentials" } });
    render(<LoginForm />);
    await signIn(user);
    expect(await screen.findByText("Invalid login credentials")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Forgot your password?" }));
    expect(screen.queryByText("Invalid login credentials")).not.toBeInTheDocument();
  });
});

describe("initial messages", () => {
  it("UI-10.3 ?error=link explains the expired link", () => {
    params.value = new URLSearchParams("error=link");
    render(<LoginForm />);
    expect(
      screen.getByText(
        "That link didn't work. It may have expired, or been opened in a different browser from the one you requested it in. Request a new one below.",
      ),
    ).toHaveClass("text-coral");
  });

  it("UI-10.3 ?deleted=1 confirms the account was deleted", () => {
    params.value = new URLSearchParams("deleted=1");
    render(<LoginForm />);
    expect(screen.getByText("Your account and everything in it have been deleted.")).toHaveClass("text-sea");
  });
});

describe("sign in", () => {
  it("UI-10.4 signs in with email and password, then goes to / and refreshes", async () => {
    const user = userEvent.setup();
    render(<LoginForm />);
    await signIn(user);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: "a@b.co", password: "secret1" });
    expect(router.refresh).toHaveBeenCalled();
  });

  it("UI-10.4 shows 'One moment…' while busy and the error message on failure", async () => {
    const user = userEvent.setup();
    let finish!: (v: unknown) => void;
    auth.signInWithPassword.mockReturnValue(new Promise((r) => (finish = r)));
    render(<LoginForm />);
    await signIn(user);
    expect(screen.getByRole("button", { name: "One moment…" })).toBeDisabled();
    finish({ error: { message: "Invalid login credentials" } });
    expect(await screen.findByText("Invalid login credentials")).toHaveClass("text-coral");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each([
    ["/tins/42?x=1", "/tins/42?x=1"],
    ["//evil.example", "/"],
    ["https://evil.example", "/"],
    ["", "/"],
  ])("UI-10.5 ?next=%s sends the user to %s", async (next, expected) => {
    params.value = new URLSearchParams({ next });
    const user = userEvent.setup();
    render(<LoginForm />);
    await signIn(user);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expected));
  });

  it.each([["/\\evil.example"], ["/\tevil"]])(
    "UI-10.5 ?next=%j (a path browsers could read as another site) falls back to /",
    async (next) => {
      params.value = new URLSearchParams({ next });
      const user = userEvent.setup();
      render(<LoginForm />);
      await signIn(user);
      await waitFor(() => expect(router.replace).toHaveBeenCalled());
      expect(router.replace).toHaveBeenCalledWith("/");
    },
  );
});

describe("sign up", () => {
  beforeEach(() => {
    params.value = new URLSearchParams("mode=signup&next=/me");
  });

  it("UI-10.6 creates the account with a trimmed display name and the callback redirect, then signs in", async () => {
    const user = userEvent.setup();
    render(<LoginForm />);
    await user.type(screen.getByPlaceholderText("Your name"), "  Ana  ");
    await user.type(email(), "a@b.co");
    await user.type(password()!, "secret1");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/me"));
    expect(router.refresh).toHaveBeenCalled();
    expect(auth.signUp).toHaveBeenCalledWith({
      email: "a@b.co",
      password: "secret1",
      options: { data: { display_name: "Ana" }, emailRedirectTo: `${ORIGIN}/auth/callback` },
    });
  });

  it("UI-10.6 a blank name is sent as no display name", async () => {
    const user = userEvent.setup();
    render(<LoginForm />);
    await user.type(screen.getByPlaceholderText("Your name"), "   ");
    await user.type(email(), "a@b.co");
    await user.type(password()!, "secret1");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(auth.signUp).toHaveBeenCalled());
    expect(auth.signUp.mock.calls[0][0].options.data).toEqual({ display_name: undefined });
  });

  it("UI-10.7 when email confirmation is required it says to check email and stays put", async () => {
    const user = userEvent.setup();
    auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
    render(<LoginForm />);
    await user.type(email(), "a@b.co");
    await user.type(password()!, "secret1");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Check your email for a link to confirm your account.")).toHaveClass("text-sea");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("UI-10.7 a sign-up error is shown", async () => {
    const user = userEvent.setup();
    auth.signUp.mockResolvedValue({ data: { session: null }, error: { message: "User already registered" } });
    render(<LoginForm />);
    await user.type(email(), "a@b.co");
    await user.type(password()!, "secret1");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("User already registered")).toHaveClass("text-coral");
  });
});

describe("forgot password", () => {
  it("UI-10.8 sends a reset link and always shows the same neutral message", async () => {
    const user = userEvent.setup();
    render(<LoginForm />);
    await user.click(screen.getByRole("button", { name: "Forgot your password?" }));
    await user.type(email(), "a@b.co");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(
      await screen.findByText("If that email has an account, a link to reset your password is on its way."),
    ).toBeInTheDocument();
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith("a@b.co", {
      redirectTo: `${ORIGIN}/auth/callback?next=/reset-password`,
    });
    expect(screen.getByRole("button", { name: "Send reset link" })).toBeEnabled();
  });

  it("UI-10.8 a reset error is shown", async () => {
    const user = userEvent.setup();
    auth.resetPasswordForEmail.mockResolvedValue({ error: { message: "Too many requests" } });
    render(<LoginForm />);
    await user.click(screen.getByRole("button", { name: "Forgot your password?" }));
    await user.type(email(), "a@b.co");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByText("Too many requests")).toHaveClass("text-coral");
  });
});
