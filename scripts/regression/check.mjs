// The whole regression check in one go: records a baseline from a git ref
// (default master, checked out in a worktree under out/), records this
// checkout, and compares them.
//
//   node scripts/regression/check.mjs [--ref <ref>] [--fresh] [filter]
//
// The baseline is kept between runs (per ref and commit); --fresh records
// it again. Only the KEEP_BASELINES most recently recorded are kept (each
// is a few hundred MB). The report (and overlays of what differs) is in out/report/.
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const out = path.join(here, "out");
const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i < 0
    ? null
    : (args.splice(i, name.startsWith("--fresh") ? 1 : 2)[1] ?? true);
};
const ref = option("--ref") ?? "master";
const fresh = option("--fresh") !== null;
const filter = args[0];
/** How many baselines to keep (the newest recorded). */
const KEEP_BASELINES = 3;

const git = (...a) =>
  execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim();
const commit = git("rev-parse", ref);
const tree = path.join(out, "base-src");
if (!fs.existsSync(tree)) {
  git("worktree", "add", "--detach", tree, commit);
} else {
  execFileSync("git", ["checkout", "--detach", "--quiet", commit], {
    cwd: tree,
  });
}
// The ref's own packages when they differ from this checkout's (e.g. a
// geometry library since removed), else this checkout's.
const sameLock =
  fs.readFileSync(path.join(tree, "package-lock.json"), "utf8") ===
  fs.readFileSync(path.join(root, "package-lock.json"), "utf8");
const modules = path.join(tree, "node_modules");
const linked = fs.existsSync(modules) && fs.lstatSync(modules).isSymbolicLink();
if (sameLock) {
  if (!fs.existsSync(modules)) {
    fs.symlinkSync(path.join(root, "node_modules"), modules);
  }
} else if (linked || !fs.existsSync(modules)) {
  fs.rmSync(modules, { recursive: true, force: true });
  console.log(`Installing ${ref}'s packages in ${tree}`);
  execFileSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], {
    cwd: tree,
    stdio: "inherit",
  });
}

const run = (...a) => {
  const r = spawnSync(process.execPath, [path.join(here, "build.mjs"), ...a], {
    stdio: "inherit",
  });
  return r.status ?? 1;
};
const baseline = path.join(out, `baseline-${commit.slice(0, 10)}`);
if (fresh || !fs.existsSync(baseline)) {
  fs.rmSync(baseline, { recursive: true, force: true });
  console.log(`Baseline: ${ref} (${commit.slice(0, 10)})`);
  run("--src", tree, "record", baseline, ...(filter ? [filter] : []));
  pruneBaselines();
}
const current = path.join(out, "current");
fs.rmSync(current, { recursive: true, force: true });
console.log("\nThis checkout:");
run("record", current, ...(filter ? [filter] : []));
const report = path.join(out, "report");
fs.rmSync(report, { recursive: true, force: true });
console.log("");
process.exit(
  run("compare", baseline, current, report, ...(filter ? [filter] : [])),
);

/** Deletes all but the newest KEEP_BASELINES baselines (this one is the newest). */
function pruneBaselines() {
  const old = fs
    .readdirSync(out)
    .filter((name) => name.startsWith("baseline-"))
    .map((name) => path.join(out, name))
    .filter((dir) => dir !== baseline)
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
    .slice(KEEP_BASELINES - 1);
  for (const dir of old) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if (old.length) {
    console.log(`Deleted ${old.length} older baseline(s)`);
  }
}
