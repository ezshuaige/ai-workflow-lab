import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function run(cmd, args) {
  console.log(`\n> ${cmd} ${args.join(" ")}`);
  execFileSync(cmd, args, { cwd: __dirname, stdio: "inherit" });
}

const msg = process.argv.slice(2).join(" ").trim();
if (!msg) {
  console.error('Usage: node site/publish.mjs "commit message"');
  process.exit(1);
}

run(process.execPath, ["build.mjs"]);
run("git", ["add", "-A"]);

const status = execFileSync("git", ["status", "--porcelain"], {
  cwd: __dirname,
  encoding: "utf8",
}).trim();

if (!status) {
  console.log("No changes to commit.");
  process.exit(0);
}

run("git", ["commit", "-m", msg]);
run("git", ["push", "origin", "main"]);
run(process.execPath, ["indexnow.mjs", "--from-git", "--wait"]);
