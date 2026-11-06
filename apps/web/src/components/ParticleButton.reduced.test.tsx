import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/** The user's operating system asks for reduced motion: the status still shows, but there are no particles and no shake. */
beforeAll(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-reduced-motion"),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
});
afterEach(() => vi.restoreAllMocks());

describe("ParticleButton with prefers-reduced-motion", () => {
  it("still shows pending and success, but never draws a burst", async () => {
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => null) as never);
    const { default: ParticleButton } = await import("./ParticleButton");
    let resolve!: () => void;
    render(<ParticleButton onClick={() => new Promise<void>((r) => (resolve = r))}>Save</ParticleButton>);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute("data-status")).toBe("pending"));
    resolve();
    await waitFor(() => expect(button.getAttribute("data-status")).toBe("success"));
    expect(within(button).getByText("Saved")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(getContext, "no canvas is ever created").not.toHaveBeenCalled();
  });

  it("an error is still shown (and reads as an error), just without the shake", async () => {
    const { default: ParticleButton } = await import("./ParticleButton");
    render(<ParticleButton onClick={() => Promise.reject(new Error("x"))}>Save</ParticleButton>);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute("data-status")).toBe("error"));
    expect(within(button).getByText("Try again")).toBeInTheDocument();
  });
});
