import { spawnSync } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Keep the checker's actual output in the fixture, including diagnostics from failed runs. */
export function runExportScript(script: string, cwd: string, env = process.env) {
  const stdoutPath = join(cwd, "stdout.log");
  const stderrPath = join(cwd, "stderr.log");
  const stdout = openSync(stdoutPath, "w");
  const stderr = openSync(stderrPath, "w");
  try {
    const result = spawnSync(process.execPath, [script], { cwd, env, stdio: ["ignore", stdout, stderr] });
    if (result.error) throw result.error;
    return { status: result.status, stdout: readFileSync(stdoutPath, "utf8"), stderr: readFileSync(stderrPath, "utf8") };
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }
}
