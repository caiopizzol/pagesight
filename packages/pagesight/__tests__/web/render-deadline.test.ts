import { expect, test } from "bun:test";
import type { Browser } from "playwright";
import { captureRendered } from "../../src/web/render-browser.js";

const options = {
  url: "http://127.0.0.1/target",
  settleMs: 0,
  timeoutMs: 50,
  viewport: { width: 800, height: 600 },
};
const pending = () => new Promise<never>(() => {});
function stuckBrowser(overrides: { newContext?: () => Promise<unknown>; newPage?: () => Promise<never> }) {
  const calls = { close: 0 };
  const context = {
    routeWebSocket: async () => {},
    route: async () => {},
    newPage: overrides.newPage ?? pending,
    close: () => {
      calls.close++;
      return pending();
    },
  };
  const browser = { newContext: overrides.newContext ?? (async () => context) };
  return { browser: browser as unknown as Browser, calls };
}

test("a capture ends at its time budget when the page never opens, and still closes the context", async () => {
  const { browser, calls } = stuckBrowser({});
  const error = await captureRendered(browser, options, false).catch((e: unknown) => e);
  expect(error).toMatchObject({ code: "render_timeout", message: "Browser capture exceeded its time budget." });
  expect(calls.close).toBe(1);
}, 2000);

test("a capture ends at its time budget when the browser context never opens", async () => {
  const { browser } = stuckBrowser({ newContext: pending });
  const error = await captureRendered(browser, options, false).catch((e: unknown) => e);
  expect(error).toMatchObject({ code: "render_timeout" });
}, 2000);

test("a context that never closes does not hide the capture's own failure", async () => {
  const { browser, calls } = stuckBrowser({ newPage: () => Promise.reject(new Error("crashed")) });
  const error = await captureRendered(browser, options, false).catch((e: unknown) => e);
  expect(error).toMatchObject({ code: "render_failed" });
  expect(calls.close).toBe(1);
}, 2000);

test("a browser context that opens after the time budget is closed without starting a capture", async () => {
  const late = Promise.withResolvers<unknown>();
  const closed = Promise.withResolvers<void>();
  const calls: string[] = [];
  const record = (name: string) => async () => {
    calls.push(name);
  };
  const { browser } = stuckBrowser({ newContext: () => late.promise });
  const error = await captureRendered(browser, options, false).catch((e: unknown) => e);
  expect(error).toMatchObject({ code: "render_timeout" });
  late.resolve({
    routeWebSocket: record("routeWebSocket"),
    route: record("route"),
    newPage: record("newPage"),
    close: async () => {
      calls.push("close");
      closed.resolve();
    },
  });
  await closed.promise;
  await Bun.sleep(0);
  expect(calls).toEqual(["close"]);
}, 2000);
