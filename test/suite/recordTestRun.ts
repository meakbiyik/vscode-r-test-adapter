import * as vscode from "vscode";

// Observe the items reported to VS Code without depending on R reporter label formatting.
export function recordTestRun(run: vscode.TestRun) {
    const outcomes: string[] = [];
    const recording: vscode.TestRun = {
        name: run.name,
        token: run.token,
        isPersisted: run.isPersisted,
        enqueued: (item) => run.enqueued(item),
        started: (item) => run.started(item),
        appendOutput: (...args) => run.appendOutput(...args),
        end: () => run.end(),
        passed(item, duration) {
            outcomes.push(`passed ${item.id}`);
            run.passed(item, duration);
        },
        skipped(item) {
            outcomes.push(`skipped ${item.id}`);
            run.skipped(item);
        },
        failed(item, messages, duration) {
            outcomes.push(`failed ${item.id}`);
            run.failed(item, messages, duration);
        },
        errored(item, messages, duration) {
            outcomes.push(`errored ${item.id}`);
            run.errored(item, messages, duration);
        },
    };
    return { recording, outcomes };
}
