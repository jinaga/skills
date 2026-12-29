// Hand-coded programmatic judge for
// skills/integrating-jinaga-reactive-viewmodels-dotnet.
//
// Mechanical checks over the generated C# and XAML for how a view model
// presents a Jinaga observer. Intentionally simple — see
// judges/dotnet-idioms.js's header for the rationale. Reads real files from
// resultProjectDir via judges/_provider-envelope.js.
//
// What it catches:
//   - A screen that uses j.Watch, which doesn't follow other users' changes.
//   - A view model that never reads IObserver.Cached, so it cannot tell
//     "nothing here yet" from "known to be empty".
//   - A loading flag that starts out true, which flashes an indicator before
//     the rows that are already on the device.
//   - An EmptyView in XAML, which appears before there is an answer.
//   - An observer that is never stopped.
//
// What it misses: whether the states are combined correctly. The llm-rubric
// and the generated tests cover that.

const fs = require("fs");
const path = require("path");
const { parseProviderEnvelope } = require("./_provider-envelope.js");

function findSourceFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "bin" || entry.name === "obj" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!/\.Tests?$/.test(entry.name)) results.push(...findSourceFiles(full));
    } else if (/\.(cs|xaml)$/.test(entry.name)) results.push(full);
  }
  return results;
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

function checkSource(raw) {
  const src = stripComments(raw);
  const problems = [];
  if (!/\.Subscribe\s*(<[^>]*>)?\s*\(/.test(src)) {
    problems.push("Nothing calls `j.Subscribe`, so tasks that other people add don't appear while the page is open.");
  }
  if (!/\.Cached\b/.test(src)) {
    problems.push("Nothing reads `IObserver.Cached`, so an empty list can't be told from one that was never loaded.");
  }
  if (/\b_?is(?:Loading|Busy)\s*=\s*true\s*;|\bIs(?:Loading|Busy)\s*\{[^{}]*\}\s*=\s*true\s*;/.test(src)) {
    problems.push("A loading flag starts out true, which flashes an indicator before the rows on the device.");
  }
  if (/\bEmptyView\b/.test(src)) {
    problems.push("Uses `EmptyView`, which appears before there is an answer; bind a sibling element instead.");
  }
  if (!/\.Stop\s*\(\s*\)/.test(src)) {
    problems.push("No observer is ever stopped.");
  }
  return problems;
}

module.exports = (output) => {
  const { resultProjectDir: projectDir, providerError, parseError } = parseProviderEnvelope(output);

  if (parseError) {
    return { pass: false, score: 0, reason: parseError };
  }
  if (!projectDir) {
    return {
      pass: false,
      score: 0,
      reason: providerError
        ? `Provider did not produce a project to check: ${providerError}`
        : "No metadata.resultProjectDir in the provider's output envelope.",
    };
  }

  let files;
  try {
    files = findSourceFiles(projectDir);
  } catch (err) {
    return { pass: false, score: 0, reason: `Could not read ${projectDir}: ${err.message}` };
  }

  const problems = checkSource(files.map((f) => fs.readFileSync(f, "utf8")).join("\n"));
  return {
    pass: problems.length === 0,
    score: problems.length === 0 ? 1 : 0,
    reason: problems.length === 0
      ? `Local-first idioms hold across ${files.length} file(s).`
      : problems.join(" "),
  };
};

module.exports.checkSource = checkSource;
