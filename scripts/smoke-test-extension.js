const childProcess = require("child_process");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");

const root = path.resolve(__dirname, "..");

class CdpClient {
  constructor(webSocketUrl) {
    this.id = 0;
    this.pending = new Map();
    this.socket = new WebSocket(webSocketUrl);
    this.opened = new Promise((resolve, reject) => {
      this.socket.onopen = resolve;
      this.socket.onerror = reject;
    });

    this.socket.onmessage = (event) => {
      const message = JSON.parse(event.data);

      if (!message.id || !this.pending.has(message.id)) {
        return;
      }

      const { resolve, reject } = this.pending.get(message.id);
      this.pending.delete(message.id);

      if (message.error) {
        reject(new Error(JSON.stringify(message.error)));
        return;
      }

      resolve(message.result);
    };
  }

  async send(method, params = {}) {
    await this.opened;
    const id = ++this.id;
    this.socket.send(JSON.stringify({ id, method, params }));

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  async evaluate(expression, options = {}) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: Boolean(options.awaitPromise),
      returnByValue: true
    });

    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || "Evaluation failed.");
    }

    return result.result.value;
  }

  close() {
    this.socket.close();
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();

    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });

    server.on("error", reject);
  });
}

function findChromium() {
  const candidates = [];

  if (process.env.CHROME_PATH) {
    candidates.push(process.env.CHROME_PATH);
  }

  if (process.env.LOCALAPPDATA) {
    const playwrightRoot = path.join(process.env.LOCALAPPDATA, "ms-playwright");

    if (fs.existsSync(playwrightRoot)) {
      for (const folder of fs.readdirSync(playwrightRoot)) {
        candidates.push(path.join(playwrightRoot, folder, "chrome-win64", "chrome.exe"));
      }
    }
  }

  candidates.push(
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"
  );

  const existing = candidates.filter((candidate) => fs.existsSync(candidate));

  if (!existing.length) {
    throw new Error("Could not find Chromium or Chrome. Set CHROME_PATH to a Chromium executable.");
  }

  return existing[0];
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);

  if (!response.ok) {
    throw new Error(`${response.status}: ${await response.text()}`);
  }

  return response.json();
}

async function waitForDevTools(port) {
  const deadline = Date.now() + 30000;

  while (Date.now() < deadline) {
    try {
      await fetchJson(`http://127.0.0.1:${port}/json/version`);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  throw new Error("Timed out waiting for Chromium remote debugging.");
}

async function waitForExtensionTarget(port) {
  const deadline = Date.now() + 30000;

  while (Date.now() < deadline) {
    const targets = await fetchJson(`http://127.0.0.1:${port}/json/list`);
    const target = targets.find((item) => item.type === "service_worker" && item.url.endsWith("/background.js"));

    if (target) {
      return target;
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error("Timed out waiting for the extension service worker.");
}

async function openPage(port, url) {
  const target = await fetchJson(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, {
    method: "PUT"
  });
  const client = new CdpClient(target.webSocketDebuggerUrl);
  await client.send("Page.enable");
  await client.send("Runtime.enable");
  return client;
}

async function waitForLocation(client, predicate) {
  const deadline = Date.now() + 10000;

  while (Date.now() < deadline) {
    const location = await client.evaluate("location.href");

    if (predicate(location)) {
      return location;
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`Timed out waiting for expected URL. Current URL: ${await client.evaluate("location.href")}`);
}

async function assertYoutubeBlocked(port, extensionId) {
  const testPage = await openPage(port, "about:blank");
  await testPage.send("Page.navigate", { url: "https://www.youtube.com/" });
  const redirectedUrl = await waitForLocation(testPage, (url) =>
    url === `chrome-extension://${extensionId}/blocked.html`
  );
  testPage.close();
  return redirectedUrl;
}

async function assertYoutubeAllowed(port) {
  const testPage = await openPage(port, "about:blank");
  await testPage.send("Page.navigate", { url: "https://www.youtube.com/" });
  const url = await waitForLocation(testPage, (location) =>
    location.startsWith("https://www.youtube.com/") || location.startsWith("http://www.youtube.com/")
  );
  testPage.close();
  return url;
}

async function extensionMessage(client, type, payload = {}) {
  return client.evaluate(
    `new Promise((resolve) => chrome.runtime.sendMessage(${JSON.stringify({ type, payload })}, resolve))`,
    { awaitPromise: true }
  );
}

async function main() {
  const chromiumPath = findChromium();
  const port = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "yt-blocker-smoke-"));
  const args = [
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${port}`,
    `--disable-extensions-except=${root}`,
    `--load-extension=${root}`,
    "--no-first-run",
    "--no-default-browser-check",
    "about:blank"
  ];
  const chromium = childProcess.spawn(chromiumPath, args, { stdio: "ignore" });

  try {
    await waitForDevTools(port);
    const extensionTarget = await waitForExtensionTarget(port);
    const extensionId = extensionTarget.url.match(/^chrome-extension:\/\/([^/]+)/)?.[1];

    if (!extensionId) {
      throw new Error("Could not determine extension id.");
    }

    const popup = await openPage(port, `chrome-extension://${extensionId}/popup.html`);
    const initialState = await extensionMessage(popup, "GET_STATE");

    if (!initialState?.ok || !initialState.state?.isBlocked) {
      throw new Error(`Initial state should be blocked: ${JSON.stringify(initialState)}`);
    }

    const initialBlockedUrl = await assertYoutubeBlocked(port, extensionId);

    const firstBreak = await extensionMessage(popup, "START_BREAK");

    if (!firstBreak?.ok || !firstBreak.state?.breakActive || firstBreak.state.breaksUsed !== 1) {
      throw new Error(`First break did not start: ${JSON.stringify(firstBreak)}`);
    }

    await assertYoutubeAllowed(port);

    const firstEnd = await extensionMessage(popup, "END_BREAK");

    if (!firstEnd?.ok || firstEnd.state?.breakActive || !firstEnd.state?.isBlocked) {
      throw new Error(`Break did not end cleanly: ${JSON.stringify(firstEnd)}`);
    }

    await assertYoutubeBlocked(port, extensionId);

    for (let breakNumber = 2; breakNumber <= 3; breakNumber += 1) {
      const breakResponse = await extensionMessage(popup, "START_BREAK");

      if (!breakResponse?.ok || breakResponse.state.breaksUsed !== breakNumber) {
        throw new Error(`Break ${breakNumber} did not start: ${JSON.stringify(breakResponse)}`);
      }

      const endResponse = await extensionMessage(popup, "END_BREAK");

      if (!endResponse?.ok || endResponse.state.breakActive) {
        throw new Error(`Break ${breakNumber} did not end: ${JSON.stringify(endResponse)}`);
      }
    }

    const fourthBreak = await extensionMessage(popup, "START_BREAK");

    if (fourthBreak?.ok || !/All 3 YouTube breaks/.test(fourthBreak?.error || "")) {
      throw new Error(`Fourth break should be rejected: ${JSON.stringify(fourthBreak)}`);
    }

    await assertYoutubeBlocked(port, extensionId);

    popup.close();
    console.log(`Smoke test passed. Default block redirected to ${initialBlockedUrl} and the 3-break cap held.`);
  } finally {
    chromium.kill();
    await new Promise((resolve) => setTimeout(resolve, 500));
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
