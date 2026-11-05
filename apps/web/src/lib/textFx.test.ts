import { beforeEach, describe, expect, it } from "vitest";
import { fxAttrs, fxSlug, FX_KEY, readFxMap, resetFx, sanitizeFx, setFx } from "./textFx";

beforeEach(() => window.localStorage.clear());

describe("per-element isolation", () => {
  it("setting an effect on one id leaves every other id untouched", () => {
    setFx("dashboard.lifeLevel", { glow: { color: "#c6f432", size: 14 } });
    expect(readFxMap()["dashboard.lifeLevel"]?.glow).toBeTruthy();
    expect(readFxMap()["dashboard.headline"]).toBeUndefined();
    expect(readFxMap()["habits.noGoonCounter"]).toBeUndefined();
    expect(readFxMap()["nav.sidebar"]).toBeUndefined();
  });

  it("several elements keep separate settings, and changing one does not alter the others", () => {
    setFx("dashboard.lifeLevel", { glow: { color: "#c6f432", size: 14 } });
    setFx("dashboard.headline", { gradient: { from: "#c6f432", to: "#a855f7", angle: 90 } });
    setFx("habits.noGoonCounter", { animation: "pulse" });
    setFx("nav.sidebar", { size: 1, weight: 700 });
    const before = JSON.stringify(readFxMap()["dashboard.lifeLevel"]);
    setFx("habits.noGoonCounter", { animation: "pulse", glow: { color: "#ff0000", size: 8 } });
    const map = readFxMap();
    expect(JSON.stringify(map["dashboard.lifeLevel"])).toBe(before);
    expect(map["dashboard.headline"]).toEqual({ gradient: { from: "#c6f432", to: "#a855f7", angle: 90 } });
    expect(map["nav.sidebar"]).toEqual({ size: 1, weight: 700 });
    expect(map["dashboard.lifeLevel"]?.gradient).toBeUndefined();
    expect(map["dashboard.lifeLevel"]?.animation).toBeUndefined();
  });

  it("card headings are keyed per title, so navigation typography and card headings never share an id", () => {
    setFx("nav.sidebar", { size: 1.2, weight: 800 });
    expect(readFxMap()["card.todays-habits@/dashboard"]).toBeUndefined();
    expect(fxAttrs(readFxMap()["card.todays-habits@/dashboard"]).attrs).toEqual({});
  });

  it("resetting one id removes only that id", () => {
    setFx("a", { animation: "pulse" });
    setFx("b", { animation: "pulse" });
    resetFx("a");
    expect(readFxMap()["a"]).toBeUndefined();
    expect(readFxMap()["b"]).toEqual({ animation: "pulse" });
  });

  it("settings survive a 'refresh' (re-read from storage) and ignore other keys", () => {
    setFx("dashboard.lifeLevel", { glow: { color: "#c6f432", size: 10 } });
    window.localStorage.setItem("something-else", "x");
    expect(JSON.parse(window.localStorage.getItem(FX_KEY)!)["dashboard.lifeLevel"].glow.size).toBe(10);
    expect(readFxMap()["dashboard.lifeLevel"]?.glow?.size).toBe(10);
  });
});

describe("fxAttrs: effects become attributes on one element", () => {
  it("no settings = no attributes and no inline style (ordinary text stays clean)", () => {
    expect(fxAttrs(undefined)).toEqual({ attrs: {}, style: {} });
    expect(fxAttrs({})).toEqual({ attrs: {}, style: {} });
  });

  it("each effect only adds its own attribute", () => {
    expect(Object.keys(fxAttrs({ glow: { color: "#ffffff", size: 10 } }).attrs)).toEqual(["data-fx-glow"]);
    expect(Object.keys(fxAttrs({ animation: "pulse" }).attrs)).toEqual(["data-fx-anim"]);
    expect(Object.keys(fxAttrs({ size: 2 }).attrs)).toEqual(["data-fx-size"]);
  });

  it("typography is independent of the colour effects", () => {
    const a = fxAttrs({ size: 2, weight: 800, spacing: 0.1 });
    expect(a.attrs).toEqual({ "data-fx-size": "", "data-fx-weight": "", "data-fx-spacing": "" });
    expect(a.style).toEqual({ "--fx-size": "2rem", "--fx-weight": 800, "--fx-spacing": "0.1em" });
  });

  it("shimmer needs a gradient", () => {
    expect(fxAttrs({ animation: "shimmer" }).attrs["data-fx-anim"]).toBeUndefined();
    expect(fxAttrs({ animation: "shimmer", gradient: { from: "#000000", to: "#ffffff", angle: 0 } }).attrs["data-fx-anim"]).toBe("shimmer");
  });
});

describe("sanitizeFx: stored values end up in CSS, so they are validated", () => {
  it("rejects anything that is not a hex colour", () => {
    expect(sanitizeFx({ glow: { color: "red; background:url(x)", size: 10 } }).glow).toBeUndefined();
    expect(sanitizeFx({ gradient: { from: "#fff", to: "#000000", angle: 10 } }).gradient).toBeUndefined();
  });
  it("clamps numbers and drops junk", () => {
    expect(sanitizeFx({ size: 999, weight: 5000, spacing: 9 })).toEqual({ size: 6, weight: 900, spacing: 0.5 });
    expect(sanitizeFx({ size: "big", animation: "spin", foo: 1 })).toEqual({});
  });
  it("survives corrupt storage", () => {
    window.localStorage.setItem(FX_KEY, "{not json");
    expect(readFxMap()).toEqual({});
  });
});

describe("fxSlug", () => {
  it("makes stable ids from titles", () => {
    expect(fxSlug("Today's habits")).toBe("todays-habits");
    expect(fxSlug("NO GOON challenge")).toBe("no-goon-challenge");
  });
});
