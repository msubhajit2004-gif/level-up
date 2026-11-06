import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ParticleButton from "./ParticleButton";

/** A promise the test settles by hand, so each state can be observed while the "operation" is genuinely still running. */
function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const fills: string[] = [];
let getContext: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fills.length = 0;
  // jsdom has no canvas: a fake 2d context lets us see when a burst is drawn and in what colour.
  getContext = vi.fn(() => ({
    scale: () => {},
    clearRect: () => {},
    save: () => {},
    restore: () => {},
    translate: () => {},
    rotate: () => {},
    fillRect: () => {},
    set fillStyle(v: string) {
      fills.push(v);
    },
    set globalAlpha(_v: number) {},
  }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(getContext as never);
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0) as unknown as number);
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const btn = () => screen.getByRole("button");
const status = () => btn().getAttribute("data-status");

describe("ParticleButton", () => {
  it("shows the spinner only while the real operation runs, then success with a burst", async () => {
    const d = deferred();
    render(<ParticleButton onClick={() => d.promise}>Save</ParticleButton>);
    expect(status()).toBe("idle");
    expect(getContext).not.toHaveBeenCalled();

    fireEvent.click(btn());
    await waitFor(() => expect(status()).toBe("pending"));
    expect(btn()).toHaveAttribute("aria-busy", "true");
    expect(getContext, "no burst while it is still running").not.toHaveBeenCalled();

    await act(async () => d.resolve());
    await waitFor(() => expect(status()).toBe("success"));
    await waitFor(() => expect(getContext, "the burst starts after success").toHaveBeenCalled());
  });

  it("a failing operation shows the error state and never bursts", async () => {
    const d = deferred();
    const onError = vi.fn();
    render(<ParticleButton onClick={() => d.promise} onError={onError}>Save</ParticleButton>);
    fireEvent.click(btn());
    await waitFor(() => expect(status()).toBe("pending"));
    await act(async () => d.reject(new Error("nope")));
    await waitFor(() => expect(status()).toBe("error"));
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "nope" }));
    expect(within(btn()).getByText("Try again")).toBeInTheDocument();
    expect(getContext).not.toHaveBeenCalled();
  });

  it("ignores a second click in the same tick and while running (no duplicate submission)", async () => {
    const d = deferred();
    const onClick = vi.fn(() => d.promise);
    render(<ParticleButton onClick={onClick}>Save</ParticleButton>);
    fireEvent.click(btn());
    fireEvent.click(btn()); // same tick, before React re-rendered
    expect(onClick).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(status()).toBe("pending"));
    fireEvent.click(btn());
    expect(onClick).toHaveBeenCalledTimes(1);
    await act(async () => d.resolve());
    await waitFor(() => expect(status()).toBe("success"));
  });

  it("a labelled button takes no new submission while success is showing", async () => {
    const onClick = vi.fn(() => Promise.resolve());
    render(<ParticleButton onClick={onClick}>Save</ParticleButton>);
    fireEvent.click(btn());
    await waitFor(() => expect(status()).toBe("success"));
    fireEvent.click(btn());
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("the round check can be clicked again straight away (undo), and does not burst when particles is off", async () => {
    const onClick = vi.fn(() => Promise.resolve());
    render(
      <ParticleButton variant="icon" particles={false} pendingLabel={null} successLabel={null} errorLabel={null} onClick={onClick} aria-label="check">
        <span>o</span>
      </ParticleButton>,
    );
    fireEvent.click(btn());
    await waitFor(() => expect(status()).toBe("success"));
    expect(getContext, "particles={false}: undoing never celebrates").not.toHaveBeenCalled();
    fireEvent.click(btn());
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("preventDefault in onClick cancels everything (a failed validation shows no spinner, check or error)", async () => {
    const onClick = vi.fn((e: React.MouseEvent) => {
      e.preventDefault();
    });
    const onSuccess = vi.fn();
    render(<ParticleButton onClick={onClick} onSuccess={onSuccess}>Save</ParticleButton>);
    fireEvent.click(btn());
    await new Promise((r) => setTimeout(r, 30));
    expect(status()).toBe("idle");
    expect(onSuccess).not.toHaveBeenCalled();
    expect(getContext).not.toHaveBeenCalled();
    // and it is not stuck: the next click works
    fireEvent.click(btn());
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("a click handler that throws shows the error state", async () => {
    render(<ParticleButton onClick={() => { throw new Error("boom"); }}>Save</ParticleButton>);
    fireEvent.click(btn());
    await waitFor(() => expect(status()).toBe("error"));
    expect(getContext).not.toHaveBeenCalled();
  });

  it("the burst takes the colour the button actually has right now (Level Up lime, then Level Down red)", async () => {
    const lime = "rgb(198, 244, 50)";
    const red = "rgb(255, 77, 77)";
    const { rerender } = render(<ParticleButton style={{ backgroundColor: lime }} onClick={() => Promise.resolve()}>Save</ParticleButton>);
    fireEvent.click(btn());
    await waitFor(() => expect(fills).toContain(lime));
    await waitFor(() => expect(status()).toBe("idle"), { timeout: 3000 });

    fills.length = 0;
    rerender(<ParticleButton style={{ backgroundColor: red }} onClick={() => Promise.resolve()}>Save</ParticleButton>);
    fireEvent.click(btn());
    await waitFor(() => expect(fills).toContain(red));
    expect(fills).not.toContain(lime);
  }, 10_000);

  it("a button with no fill (the round check) bursts in its text colour", async () => {
    render(
      <ParticleButton variant="icon" style={{ color: "rgb(255, 77, 77)" }} pendingLabel={null} successLabel={null} errorLabel={null} onClick={() => Promise.resolve()} aria-label="c">
        <span>o</span>
      </ParticleButton>,
    );
    fireEvent.click(btn());
    await waitFor(() => expect(fills).toContain("rgb(255, 77, 77)"));
  });

  it("announces each state to screen readers without relying on the visible label", async () => {
    const d = deferred();
    render(<ParticleButton variant="icon" announce={{ pending: "Saving", success: "Habit completed", error: "Could not save" }} pendingLabel={null} successLabel={null} errorLabel={null} onClick={() => d.promise} aria-label="c"><span>o</span></ParticleButton>);
    fireEvent.click(btn());
    await waitFor(() => expect(screen.getByText("Saving")).toBeInTheDocument());
    await act(async () => d.resolve());
    await waitFor(() => expect(screen.getByText("Habit completed")).toBeInTheDocument());
  });

  it("a plain click handler (no promise) goes straight to success", async () => {
    const onSuccess = vi.fn();
    render(<ParticleButton onClick={() => undefined} onSuccess={onSuccess}>Go</ParticleButton>);
    fireEvent.click(btn());
    await waitFor(() => expect(status()).toBe("success"));
    expect(onSuccess).toHaveBeenCalled();
  });
});
