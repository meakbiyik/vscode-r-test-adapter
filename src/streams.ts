import { spawn } from "child_process";
import * as path from "path";
import * as vscode from "vscode";
import { DebugProtocol } from "@vscode/debugprotocol";
import { ANSI, encodeNodeId, findTestRecursively } from "./util";
import { TestResult } from "./testthat/reporter";
import { testEnvironment } from "./environment";

type Write = (chunk: string) => void;

// Process data and DAP output events can both split a line at any character.
function lineBuffer(consume: Write) {
    let pending = "";
    return {
        write(chunk: string) {
            const lines = (pending + chunk).split(/\r?\n/);
            pending = lines.pop()!;
            lines.forEach(consume);
        },
        flush() {
            if (pending) consume(pending);
        },
    };
}

const reporterMarker = "VSCODE_R_TEST:";

// jsonlite encodes NULL labels as {} for top-level expectations.
function isReporterLabel(value: unknown) {
    return (
        value == null ||
        typeof value === "string" ||
        (typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0)
    );
}

function parseReporterLine(line: string): TestResult | undefined {
    try {
        const data = JSON.parse(line);
        if (!data || typeof data !== "object") return;
        if (!isReporterLabel(data.test) || !isReporterLabel(data.filename)) return;
        if (data.type !== "add_result" && "result" in data) return;
        if (data.location != null && typeof data.location !== "string") return;
        if (data.message != null && typeof data.message !== "string") return;
        switch (data.type) {
            case "start_reporter":
            case "end_reporter":
                return data;
            case "start_file":
            case "end_file":
                return "filename" in data ? data : undefined;
            case "start_test":
            case "end_test":
                return "test" in data ? data : undefined;
            case "add_result":
                if (["success", "failure", "warning", "error", "skip"].includes(data.result)) {
                    return data;
                }
        }
    } catch {
        // Ordinary R output is not necessarily JSON.
    }
    return undefined;
}

// testthat 3.3 joins describe/it labels with " / ". Build aliases from the
// tree, not by replacing separators that may also occur in either title.
function groupedNames(selection: vscode.TestItem) {
    const names = new Map<string, vscode.TestItem | null>();
    function visit(item: vscode.TestItem) {
        const group = item.parent;
        if (group && group.id !== selection.uri!.path) {
            const name = `${group.label} / ${item.label}`;
            names.set(name, names.has(name) ? null : item);
        }
        item.children.forEach(visit);
    }
    visit(selection);
    return names;
}

function testthatItem(
    test: vscode.TestItem,
    data: TestResult,
    groups: Map<string, vscode.TestItem | null>
): vscode.TestItem | undefined {
    const wholeFile = test.id === test.uri!.path;
    if (typeof data.test === "string" && data.test.length) {
        const id = encodeNodeId(test.uri!.fsPath, data.test);
        if (id === test.id) return test;
        const exact = findTestRecursively(id, test);
        const alias = groups.get(data.test);
        // A slash label can identify multiple grouped tests or a literal top-level test.
        if (wholeFile && (alias === null || (alias && exact && alias !== exact))) return test;
        return exact ?? alias ?? (wholeFile ? test : undefined);
    }
    // jsonlite serializes NULL names as {} for code outside test_that(). Keep
    // setup diagnostics, but don't pass a selected test on a top-level assertion.
    if (!wholeFile && (data.type === "start_test" || data.result === "success")) return;
    return test;
}

const priority = { success: 0, skip: 1, warning: 2, failure: 3, error: 4 };

interface Outcome {
    started: number;
    duration?: number;
    result?: TestResult["result"];
    reported?: TestResult["result"];
    messages: vscode.TestMessage[];
}

export abstract class VSCodeEventStream {
    protected abstract execute(stdout: Write, stderr: Write): Promise<void>;

    async start(run: vscode.TestRun, test: vscode.TestItem, tinytest: boolean): Promise<string> {
        const groups = tinytest ? undefined : groupedNames(test);
        const outcomes = new Map<vscode.TestItem, Outcome>();
        let output = "";
        const append = (line: string) => {
            output += line + "\r\n";
            run.appendOutput(line + "\r\n");
        };
        const settle = (item: vscode.TestItem, outcome: Outcome) => {
            if (outcome.reported === outcome.result) return;
            outcome.reported = outcome.result;
            const duration = outcome.duration;
            switch (outcome.result) {
                case "error":
                    run.errored(item, outcome.messages, duration);
                    break;
                case "warning":
                case "failure":
                    run.failed(item, outcome.messages, duration);
                    break;
                case "skip":
                    run.skipped(item);
                    break;
                case "success":
                    run.passed(item, duration);
                    break;
            }
        };
        const stderr = lineBuffer((line) => append(`${ANSI.red}${line}${ANSI.reset}`));
        const stdout = lineBuffer((line) => {
            // Match the opening JSON object too: the marker itself can occur in messages.
            const marker = line.lastIndexOf(reporterMarker + '{"');
            const record = marker < 0 ? line : line.slice(marker + reporterMarker.length);
            const data = parseReporterLine(record);
            if (!data) return append(line);
            if (marker > 0) append(line.slice(0, marker));
            output += record + "\n";
            if (!["start_test", "add_result", "end_test"].includes(data.type)) return;

            const item = groups ? testthatItem(test, data, groups) : test;
            if (!item) return;
            let outcome = outcomes.get(item);
            if (data.type === "end_test") {
                // Unknown labels fall back to the file, which aggregates multiple tests.
                if (
                    !tinytest &&
                    outcome &&
                    typeof data.test === "string" &&
                    data.test &&
                    item.id !== test.uri!.path
                ) {
                    settle(item, outcome);
                }
                return;
            }
            if (!outcome) {
                outcome = { started: Date.now(), messages: [] };
                outcomes.set(item, outcome);
                run.started(item);
            }
            if (data.type !== "add_result" || !data.result) return;
            outcome.duration = Date.now() - outcome.started;

            // An item may have many expectations. Never let a later success hide a diagnostic.
            const result = data.result;
            if (!outcome.result || priority[result] > priority[outcome.result]) {
                outcome.result = result;
            }
            const diagnostic = result !== "success" && result !== "skip";
            const prefix = diagnostic ? result[0].toUpperCase() + result.slice(1) + ": " : "";
            const location = typeof data.location === "string" ? data.location : "";
            const detail = typeof data.message === "string" ? data.message : "";
            const message =
                prefix + (detail || (diagnostic ? location || "No message supplied" : ""));
            if (diagnostic) outcome.messages.push(new vscode.TestMessage(message));
            if (message) {
                const row = tinytest && location.match(/:(\d+):\d+$/);
                const source =
                    row && Number(row[1]) > 0
                        ? new vscode.Location(test.uri!, new vscode.Position(Number(row[1]) - 1, 1))
                        : undefined;
                const label = source && row ? `${path.basename(test.uri!.fsPath)}:${row[1]}: ` : "";
                const text = message.replace(/\r?\n/g, "\r\n");
                run.appendOutput(
                    `${label}${diagnostic ? ANSI.red : ANSI.reset}${text}${ANSI.reset}\r\n`,
                    source,
                    item
                );
            }
        });

        let completed = false;
        try {
            await this.execute(stdout.write, stderr.write);
            completed = true;
        } finally {
            stdout.flush();
            stderr.flush();
            for (const [item, outcome] of outcomes) {
                if (completed || outcome.result !== "success") settle(item, outcome);
            }
        }
        return output;
    }
}

export class ProcessChannel extends VSCodeEventStream {
    constructor(
        private executable: string,
        private args: string[],
        private cwd: vscode.WorkspaceFolder
    ) {
        super();
    }

    protected execute(stdout: Write, stderr: Write): Promise<void> {
        return new Promise((resolve, reject) => {
            const overrides = vscode.workspace.getConfiguration("RTestAdapter", this.cwd.uri).get("env");
            const child = spawn(this.executable, this.args, {
                cwd: this.cwd.uri.fsPath,
                env: testEnvironment(overrides),
            });
            child.stdout.setEncoding("utf8").on("data", stdout);
            child.stderr.setEncoding("utf8").on("data", stderr);
            child.once("error", reject);
            // Unlike exit, close waits for both output streams to drain.
            child.once("close", (code, signal) => {
                if (code === 0) resolve();
                else
                    reject(
                        Error(`Rscript exited with ${signal ? `signal ${signal}` : `code ${code}`}`)
                    );
            });
        });
    }
}

export class DebugChannel extends VSCodeEventStream {
    constructor(
        private folder: vscode.WorkspaceFolder,
        private file: string,
        private debug: Pick<
            typeof vscode.debug,
            "registerDebugAdapterTrackerFactory" | "startDebugging"
        > = vscode.debug
    ) {
        super();
    }

    protected async execute(stdout: Write, stderr: Write): Promise<void> {
        const config = {
            type: "R-Debugger",
            name: "Launch R File",
            request: "launch",
            debugMode: "file",
            file: this.file,
            allowGlobalDebugging: false,
        };
        let registration: vscode.Disposable | undefined;
        try {
            await new Promise<void>((resolve, reject) => {
                registration = this.debug.registerDebugAdapterTrackerFactory(config.type, {
                    createDebugAdapterTracker(session) {
                        if (
                            !session.configuration.file ||
                            path.normalize(session.configuration.file) !==
                                path.normalize(config.file)
                        )
                            return;
                        let exitCode = 0;
                        const finish = () =>
                            exitCode === 0
                                ? resolve()
                                : reject(Error(`Rscript exited with code ${exitCode}`));
                        return {
                            onWillStopSession: finish,
                            onError: reject,
                            onExit(code, signal) {
                                if (signal || code)
                                    reject(Error(`R debugger exited: ${signal || code}`));
                                else finish();
                            },
                            onDidSendMessage(message: DebugProtocol.ProtocolMessage) {
                                if (message.type !== "event") return;
                                const event = message as DebugProtocol.Event;
                                if (event.event === "output") {
                                    const { category, output } = (
                                        event as DebugProtocol.OutputEvent
                                    ).body;
                                    if (category === "stdout") stdout(output);
                                    if (category === "stderr") stderr(output);
                                } else if (event.event === "exited") {
                                    exitCode = (event as DebugProtocol.ExitedEvent).body.exitCode;
                                } else if (event.event === "terminated") {
                                    finish();
                                }
                            },
                        };
                    },
                });
                this.debug.startDebugging(this.folder, config).then((started) => {
                    if (!started) reject(Error("R debugging did not start"));
                }, reject);
            });
        } finally {
            registration?.dispose();
        }
    }
}
