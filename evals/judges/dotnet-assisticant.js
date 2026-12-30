// Hand-coded programmatic judge for skills/assisticant-view-models.
//
// Mechanical checks over the generated C# for a view model that uses
// Assisticant's source generators. Intentionally simple — see
// judges/dotnet-idioms.js's header for the rationale. Reads real files from
// resultProjectDir via judges/_provider-envelope.js.
//
// What it catches:
//   - A command that was written by hand, or with another MVVM toolkit.
//   - An `async void` method, which hides when the command finishes.
//   - No CancellationToken in a [Command] method, so nothing can cancel it.
//   - A busy flag that is set by hand instead of reading IsRunning.
//   - CanExecuteChanged or PropertyChanged raised by hand.
//   - A bound class without [NotifyPropertyChanged], which MAUI never updates.
//
// What it misses: whether a timeout is told apart from a cancellation. The
// llm-rubric and the generated tests cover that.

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
    } else if (entry.name.endsWith(".cs")) results.push(full);
  }
  return results;
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

function checkSource(raw) {
  const src = stripComments(raw);
  const problems = [];
  if (/\bCommunityToolkit\b|\[\s*(RelayCommand|ObservableProperty)\b/.test(src)) {
    problems.push("Uses CommunityToolkit.Mvvm alongside or instead of Assisticant.");
  }
  if (/:\s*[^{;]*\bICommand\b[^{;]*\{|\bnew\s+(Async)?(Relay|Generated\w*)?Command\s*(<|\()/.test(src)) {
    problems.push("Writes a command by hand instead of putting `[Command]` on a method.");
  }
  if (/\basync\s+void\b/.test(src)) {
    problems.push("Has an `async void` method; a command that waits returns `Task`.");
  }
  if (!/\[\s*Command\b[^\]]*\]\s*(?:\w+\s+)*Task\s+\w+\s*\([^)]*\bCancellationToken\b/.test(src)) {
    problems.push("No `[Command]` method returns `Task` and takes a `CancellationToken`.");
  }
  if (/\b_?is(?:Sending|Busy|Running|Uploading)\w*(?:\.Value)?\s*=\s*(?:true|false)\s*;/i.test(src)) {
    problems.push("Sets a busy flag by hand; read the command's `IsRunning`.");
  }
  if (!/\w+Command\.IsRunning\b/.test(src)) {
    problems.push("Nothing reads the command's `IsRunning`.");
  }
  if (/\b(CanExecuteChanged|PropertyChanged)\s*(\?\.\s*Invoke)?\s*\(|\b(ChangeCanExecute|NotifyCanExecuteChanged|OnPropertyChanged)\s*\(/.test(src)) {
    problems.push("Raises a change by hand; Assisticant discovers dependencies.");
  }
  if (!/\[\s*NotifyPropertyChanged\s*\]/.test(src)) {
    problems.push("The view model lacks `[NotifyPropertyChanged]`, so MAUI bindings never update.");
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
      ? `Assisticant idioms hold across ${files.length} file(s).`
      : problems.join(" "),
  };
};

module.exports.checkSource = checkSource;
