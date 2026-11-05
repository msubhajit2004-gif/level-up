import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
const refresh = vi.fn();
const signUp = vi.fn();
const signInWithPassword = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signUp, signInWithPassword } }) }));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseConfigured: true, SUPABASE_URL: "http://x", SUPABASE_ANON_KEY: "k" }));

import { AuthForm } from "./AuthForm";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AuthForm", () => {
  it("sign-up shows every validation error and makes no network call when the form is empty", async () => {
    render(<AuthForm mode="signup" />);
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Display name is required")).toBeInTheDocument();
    expect(screen.getByText("Email is required")).toBeInTheDocument();
    expect(screen.getByText("Password is required")).toBeInTheDocument();
    expect(signUp).not.toHaveBeenCalled();
  });

  it("sign-up rejects a weak password locally", async () => {
    render(<AuthForm mode="signup" />);
    await userEvent.type(screen.getByLabelText("Display name"), "Sam");
    await userEvent.type(screen.getByLabelText("Email"), "sam@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "short");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText(/at least 8 characters/)).toBeInTheDocument();
    expect(signUp).not.toHaveBeenCalled();
  });

  it("sign-in sends the trimmed email and goes to the dashboard on success", async () => {
    signInWithPassword.mockResolvedValue({ error: null });
    render(<AuthForm mode="login" />);
    await userEvent.type(screen.getByLabelText("Email"), "  sam@example.com ");
    await userEvent.type(screen.getByLabelText("Password"), "abcdefg1");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(signInWithPassword).toHaveBeenCalledWith({ email: "sam@example.com", password: "abcdefg1" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard"));
  });

  it("shows the server's error and stays on the page", async () => {
    signInWithPassword.mockResolvedValue({ error: new Error("Invalid login credentials") });
    render(<AuthForm mode="login" />);
    await userEvent.type(screen.getByLabelText("Email"), "sam@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "wrongpass1");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid login credentials");
    expect(replace).not.toHaveBeenCalled();
  });

  it("tells the user when email confirmation is required instead of pretending they are signed in", async () => {
    signUp.mockResolvedValue({ data: { session: null }, error: null });
    render(<AuthForm mode="signup" />);
    await userEvent.type(screen.getByLabelText("Display name"), "Sam");
    await userEvent.type(screen.getByLabelText("Email"), "sam@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "abcdefg1");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText(/Check your email to confirm/)).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows a confirmation-failed notice passed in from the server", () => {
    render(<AuthForm mode="login" notice="That confirmation link is invalid or expired." />);
    expect(screen.getByRole("alert")).toHaveTextContent("invalid or expired");
  });
});
