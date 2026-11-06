import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { LevelModeProvider, LevelSwitch, useLevelMode } from "./LevelMode";

function Probe() {
  const { mode, setAuto } = useLevelMode();
  return (
    <>
      <span data-testid="mode">{mode}</span>
      <button onClick={() => setAuto("down")}>engine says down</button>
      <button onClick={() => setAuto("up")}>engine says up</button>
    </>
  );
}

const mount = () =>
  render(
    <LevelModeProvider>
      <LevelSwitch />
      <Probe />
    </LevelModeProvider>,
  );

describe("Level Up / Level Down mode", () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.level;
  });

  it("starts on Level Up and the engine can flip it to Level Down and back", () => {
    mount();
    expect(screen.getByTestId("mode")).toHaveTextContent("up");
    fireEvent.click(screen.getByText("engine says down"));
    expect(screen.getByTestId("mode")).toHaveTextContent("down");
    expect(document.documentElement.dataset.level).toBe("down");
    fireEvent.click(screen.getByText("engine says up"));
    expect(document.documentElement.dataset.level).toBe("up");
  });

  it("a manual arrow choice beats the engine, persists, and Auto hands control back", () => {
    mount();
    fireEvent.click(screen.getByLabelText("Show Level Down"));
    expect(screen.getByTestId("mode")).toHaveTextContent("down");
    expect(window.localStorage.getItem("levelup.level.override")).toBe("down");

    fireEvent.click(screen.getByText("engine says up")); // the engine disagrees: the manual choice wins
    expect(screen.getByTestId("mode")).toHaveTextContent("down");
    expect(screen.getByLabelText("Show Level Down")).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByText("Auto"));
    expect(screen.getByTestId("mode")).toHaveTextContent("up");
    expect(window.localStorage.getItem("levelup.level.override")).toBeNull();
  });

  it("restores the stored choice on load", () => {
    window.localStorage.setItem("levelup.level.override", "down");
    act(() => {
      mount();
    });
    expect(screen.getByTestId("mode")).toHaveTextContent("down");
  });
});
