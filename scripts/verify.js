/**
 * すべての検証をまとめて実行する。互いに独立なものは並列に流し、失敗したものの出力だけを表示する。
 * 使い方: npm run verify
 */
import { spawn } from "node:child_process";

function run(name, command) {
  const began = performance.now();
  return new Promise((resolve) => {
    const child = spawn(command, { shell: true, env: { ...process.env, FORCE_COLOR: "0" } });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.on("close", (code) => {
      const seconds = ((performance.now() - began) / 1000).toFixed(1);
      const summary = /^\s*(Tests .*|\d+ passed.*)$/m.exec(output)?.[1] ?? "";
      console.log(`${code === 0 ? "OK" : "NG"} ${name} ${seconds}s ${summary}`);
      if (code !== 0) console.log(output);
      resolve(code === 0);
    });
  });
}

const results = await Promise.all([
  run("typecheck", "npm run -s typecheck"),
  run("lint", "npm run -s lint"),
  run("unit", "npm test"),
  run("build", "npm run -s build").then((ok) => ok && run("e2e", "npm run -s test:e2e")),
]);
process.exitCode = results.every(Boolean) ? 0 : 1;
