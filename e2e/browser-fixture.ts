import { test as base, expect } from "@playwright/test";

/** Assertions can pass after a recovered React error; do not silently accept those errors. */
export const test = base.extend<{ browserHealth: void }>({
  browserHealth: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.name + ": " + error.message));
      page.on("console", (message) => {
        const text = message.text();
        if (
          message.type() === "error" &&
          /Invalid hook call|(?:Type|Reference|Syntax|Range)Error|Maximum update depth|Uncaught|React has detected|Cannot read properties|No QueryClient set/.test(
            text,
          )
        )
          errors.push(text);
      });
      await use();
      expect(errors, "Unhandled browser errors or recovered React runtime failures").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };
export type { Page, APIRequestContext } from "@playwright/test";
