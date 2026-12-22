import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const NODE_FLAGS = ["--disable-warning=ExperimentalWarning"];

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, resolve));
  const address = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  if (address === null || typeof address === "string") throw new Error("空きポートがありません");
  return address.port;
}

/** npm start と同じコマンドで、専用の DATA_DIR を持つサーバーを起動・停止する。 */
export class AppServer {
  readonly dataDirectory = mkdtempSync(path.join(tmpdir(), "cms-e2e-"));
  url = "";
  errors = "";
  #process: ChildProcess | undefined;

  /** 起動し、/healthz が 200 を返すまでのミリ秒を返す。 */
  async start(): Promise<number> {
    // 再起動では、開いたままの画面から続けて使えるように同じポートを使う。
    const port = this.url ? Number(new URL(this.url).port) : await freePort();
    this.url = `http://localhost:${port}`;
    const began = performance.now();
    const env = { ...process.env, PORT: String(port), DATA_DIR: this.dataDirectory };
    const child = spawn(process.execPath, [...NODE_FLAGS, "server.js"], { cwd: ROOT, env });
    child.stderr.on("data", (chunk) => {
      this.errors += chunk;
    });
    this.#process = child;
    while (performance.now() - began < 10_000) {
      const response = await fetch(`${this.url}/healthz`).catch(() => undefined);
      if (response?.status === 200) return performance.now() - began;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`10 秒以内に起動しませんでした\n${this.errors}`);
  }

  async stop(signal: NodeJS.Signals = "SIGTERM"): Promise<void> {
    const child = this.#process;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill(signal);
    await exited;
  }

  /** 履歴と現在の状態の一致などを検査する。問題があれば例外になる。 */
  checkData(): string {
    const env = { ...process.env, DATA_DIR: this.dataDirectory };
    const args = [...NODE_FLAGS, "scripts/check-data.ts"];
    return execFileSync(process.execPath, args, { cwd: ROOT, env, encoding: "utf8" });
  }

  removeData(): void {
    rmSync(this.dataDirectory, { recursive: true, force: true });
  }
}
