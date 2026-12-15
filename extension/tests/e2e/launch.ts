import { chromium, type BrowserContext } from "@playwright/test";
/** Current Chrome for Testing loads unpacked extensions through browser-level CDP.
 * This flag is test-only and never appears in the extension or installation flow. */
export async function launchExtensionContext(
  userDataDir: string,
  options: NonNullable<Parameters<typeof chromium.launchPersistentContext>[1]>,
): Promise<BrowserContext> {
  const flag = options.args?.find((s) => s.startsWith("--load-extension="));
  if (!flag) throw new Error("Missing test extension path");
  const path = flag.slice("--load-extension=".length);
  const context = await chromium.launchPersistentContext(userDataDir, {
    ...options,
    ignoreDefaultArgs: [
      ...(Array.isArray(options.ignoreDefaultArgs)
        ? options.ignoreDefaultArgs
        : []),
      "--disable-extensions",
    ],
    args: [
      ...(options.args ?? []).filter(
        (s) =>
          !s.startsWith("--load-extension=") &&
          !s.startsWith("--disable-extensions-except="),
      ),
      "--enable-unsafe-extension-debugging",
    ],
  });
  try {
    const session = await context.browser()!.newBrowserCDPSession();
    await session.send("Extensions.loadUnpacked", { path });
    await session.detach();
    return context;
  } catch (error) {
    await context.close();
    throw error;
  }
}
