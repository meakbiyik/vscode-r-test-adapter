import { strict as assert } from "assert";
import { promises as fs } from "fs";
import * as path from "path";
import * as tmp from "tmp-promise";
import * as vscode from "vscode";
import { DebugChannel, ProcessChannel, VSCodeEventStream } from "../../src/streams";
import { encodeNodeId, getDevtoolsVersion, getRscriptCommand, TestingTools } from "../../src/util";

class ChunkChannel extends VSCodeEventStream {
    constructor(private chunks: string[]) {
        super();
    }

    protected async execute(stdout: (chunk: string) => void, stderr: (chunk: string) => void) {
        this.chunks.forEach(stdout);
        stderr("std");
        stderr("err");
    }
}

function fixture() {
    const uri = vscode.Uri.file(path.resolve("test sample.R"));
    const child = {
        uri,
        id: encodeNodeId(uri.fsPath, "sample"),
        children: [],
    } as unknown as vscode.TestItem;
    const later = { ...child, id: encodeNodeId(uri.fsPath, "later") };
    const file = { uri, id: uri.path, children: [child, later] } as unknown as vscode.TestItem;
    const states: string[] = [];
    let output = "";
    const run = {
        appendOutput(text: string) {
            output += text;
        },
        started() {},
        passed(item: vscode.TestItem) {
            states.push(`passed ${item.id}`);
        },
        skipped(item: vscode.TestItem) {
            states.push(`skipped ${item.id}`);
        },
        failed(item: vscode.TestItem) {
            states.push(`failed ${item.id}`);
        },
        errored(item: vscode.TestItem) {
            states.push(`errored ${item.id}`);
        },
    } as unknown as vscode.TestRun;
    function add(parent: vscode.TestItem, label: string) {
        const item = {
            id: encodeNodeId(file.uri!.fsPath, label, parent === file ? undefined : parent.label),
            uri: file.uri,
            label,
            parent,
            children: [],
        } as unknown as vscode.TestItem;
        (parent.children as unknown as vscode.TestItem[]).push(item);
        return item;
    }
    return { add, child, file, states, run, output: () => output };
}

suite("streams", () => {
    test("split CRLF, coalesced records, ordinary JSON and unterminated tails", async () => {
        const { run, file, child, states, output } = fixture();
        await new ChunkChannel([
            "hello\r",
            '\n{"type":"log"}\n42\n{"type":"add_',
            'result","test":{},"result":"warning","message":"setup"}\r\n' +
                '{"type":"add_result","test":"sample","result":"success"}\n' +
                '{"type":"add_result","result":"error","message":"teardown"}',
        ]).start(run, file, false);
        assert.deepEqual(states, [`errored ${file.id}`, `passed ${child.id}`]);
        assert.ok(output().includes('hello\r\n{"type":"log"}\r\n42\r\n'));
        assert.ok(output().includes("stderr"));
        assert.ok(output().includes("Warning: setup"));
        assert.ok(output().includes("Error: teardown"));
        assert.ok(!output().includes("[object Object]"));
    });

    test("split reporter markers separate ordinary output from coalesced records", async () => {
        const { run, file, child, states, output } = fixture();
        await new ChunkChannel([
            "\nprogressVSCODE_R_",
            'TEST:{"type":"add_result","test":"sample","result":"error","message":"oops"}\r',
            '\nVSCODE_R_TEST:{"type":"end_test","test":"sample"}\n' +
                'VSCODE_R_TEST:{"type":"add_result","test":"sample","result":"success"}\n',
        ]).start(run, file, false);
        assert.deepEqual(states, [`errored ${child.id}`]);
        assert.ok(output().startsWith("\r\nprogress\r\n"));
        assert.ok(output().includes("Error: oops"));
    });

    test("malformed records remain ordinary output and cannot set outcomes", async () => {
        const { run, file, states, output } = fixture();
        const lines = [
            '{"type":"start_test","test":"sample","result":true}',
            '{"type":"start_test","test":"sample","result":"success"}',
            '{"type":"add_result","test":42,"result":"failure"}',
            'VSCODE_R_TEST:{"type":"add_result","test":"sample","result":true}',
        ];
        await new ChunkChannel([lines.join("\n")]).start(run, file, false);
        assert.deepEqual(states, []);
        assert.ok(output().startsWith(lines.join("\r\n")));
    });

    test("unknown labels and tinytest aggregate through end_test", async () => {
        for (const tinytest of [false, true]) {
            const { run, file, states } = fixture();
            await new ChunkChannel([
                '{"type":"add_result","test":"unknown","result":"success"}\n',
                '{"type":"end_test","test":"unknown"}\n',
                '{"type":"add_result","test":"unknown","result":"error"}',
            ]).start(run, file, tinytest);
            assert.deepEqual(states, [`errored ${file.id}`]);
        }
    });

    test("single test ignores substring matches but retains file warnings over later success", async () => {
        const { run, child, states, output } = fixture();
        await new ChunkChannel([
            '{"type":"add_result","test":"amp","result":"error","message":"unrelated"}\n',
            '{"type":"add_result","test":null,"result":"warning","message":"setup"}\n',
            '{"type":"add_result","test":"sample","result":"success"}',
        ]).start(run, child, false);
        assert.deepEqual(states, [`failed ${child.id}`]);
        assert.ok(!output().includes("unrelated"));
    });

    test("ambiguous slash labels fall back to the file but respect narrower selections", async () => {
        const { add, file, run, states } = fixture();
        const group = add(file, "a");
        const first = add(group, "b / c");
        const second = add(add(file, "a / b"), "c");
        const grouped = add(group, "d");
        const literal = add(file, "a / d");
        async function check(selection: vscode.TestItem, test: string, expected: vscode.TestItem) {
            states.length = 0;
            await new ChunkChannel([
                JSON.stringify({ type: "add_result", test, result: "failure" }),
            ]).start(run, selection, false);
            assert.deepEqual(states, [`failed ${expected.id}`]);
        }
        await check(file, "a / b / c", file);
        await check(file, "a / d", file);
        await check(group, "a / b / c", first);
        await check(second, "a / b / c", second);
        await check(group, "a / d", grouped);
        await check(literal, "a / d", literal);
        await check(file, "a: b / c", first);
        await check(file, "a / b: c", second);
    });

    for (const separator of [": ", " / "]) {
        test(`testthat ${JSON.stringify(separator)} resolves only selected children`, async () => {
            const { add, file, run, states } = fixture();
            const group = add(file, "group / literal: prefix");
            const child = add(group, "leaf: one / two");
            const sibling = add(group, `${child.label} more`);
            const other = add(add(file, "other"), child.label);
            const literal = add(file, "literal / top: level");
            function result(item: vscode.TestItem, result: string) {
                const test =
                    item.parent === file ? item.label : item.parent!.label + separator + item.label;
                return (
                    [
                        JSON.stringify({ type: "start_test", test }),
                        JSON.stringify({ type: "add_result", test, result }),
                        JSON.stringify({ type: "end_test", test }),
                    ].join("\n") + "\n"
                );
            }
            // testthat 3.3 also wraps the children in group-level events.
            const groupEvent = (type: string) =>
                separator === " / " ? JSON.stringify({ type, test: group.label }) + "\n" : "";
            const records = [
                result(other, "error"),
                groupEvent("start_test"),
                result(sibling, "failure"),
                result(child, "success"),
                groupEvent("end_test"),
                result(literal, "skip"),
            ];
            await new ChunkChannel(records).start(run, file, false);
            assert.deepEqual(states, [
                `errored ${other.id}`,
                `failed ${sibling.id}`,
                `passed ${child.id}`,
                `skipped ${literal.id}`,
            ]);
            states.length = 0;
            await new ChunkChannel(records).start(run, group, false);
            assert.deepEqual(states, [`failed ${sibling.id}`, `passed ${child.id}`]);
            states.length = 0;
            await new ChunkChannel(records).start(run, child, false);
            assert.deepEqual(states, [`passed ${child.id}`]);
        });
    }

    test("tinytest path labels target the file and keep earlier failures", async () => {
        const { run, file, states, output } = fixture();
        await new ChunkChannel([
            '{"type":"add_result","test":"C:/test.R","result":"failure","location":"test.R:3:4","message":"oops"}\n',
            '{"type":"add_result","test":"C:/test.R","result":"success"}',
        ]).start(run, file, true);
        assert.deepEqual(states, [`failed ${file.id}`]);
        assert.ok(output().includes("Failure: oops"));
    });

    test("unnamed assertions cannot pass an unrelated single test", async () => {
        const { run, child, states } = fixture();
        await new ChunkChannel(['{"type":"add_result","test":{},"result":"success"}']).start(
            run,
            child,
            false
        );
        assert.deepEqual(states, []);
    });

    test("bundled reporter preserves failures after cat without a newline", async () => {
        const { run, file, child, states, output } = fixture();
        const tools = { log: { info() {}, warn() {} } } as TestingTools;
        const executable = await getRscriptCommand(tools);
        const cwd = {
            uri: vscode.Uri.file(path.resolve(__dirname, "../../..")),
        } as vscode.WorkspaceFolder;
        const script =
            "library(testthat); source('src/testthat/reporter/R/reporter-vscode.R'); " +
            "with_reporter(VSCodeReporter, test_that('sample', {" +
            "expect_true(TRUE); cat('progress'); expect_true(FALSE)}))";
        await new ProcessChannel(executable, ["--vanilla", "-e", script], cwd).start(
            run,
            file,
            false
        );
        assert.deepEqual(states, [`failed ${child.id}`]);
        assert.ok(output().includes("progress\r\n"));
        assert.ok(output().includes("Failure:"));
    });

    test("version probe ignores numeric and unterminated profile output", async () => {
        const tools = { log: { info() {}, warn() {} } } as TestingTools;
        const executable = await getRscriptCommand(tools);
        const expected = await getDevtoolsVersion(tools, executable);
        await tmp.withFile(async ({ path: profile }) => {
            await fs.writeFile(profile, `cat('99.88.77\\nloading')\n`);
            const previous = process.env.R_PROFILE_USER;
            try {
                process.env.R_PROFILE_USER = profile;
                assert.deepEqual(await getDevtoolsVersion(tools, executable), expected);
            } finally {
                if (previous === undefined) delete process.env.R_PROFILE_USER;
                else process.env.R_PROFILE_USER = previous;
            }
        });
    });

    test("Rscript receives spaced loader paths and drains output on nonzero close", async () => {
        const { run, file, child, states, output } = fixture();
        const tools = { log: { info() {}, warn() {} } } as TestingTools;
        const executable = await getRscriptCommand(tools);
        await tmp.withDir(
            async ({ path: dir }) => {
                const cwd = { uri: vscode.Uri.file(dir) } as vscode.WorkspaceFolder;
                const loader = path.join(dir, "test loader & spaces.R");
                const missing = path.join(dir, "missing Rscript");
                await assert.rejects(getDevtoolsVersion(tools, missing), /ENOENT/);
                await assert.rejects(
                    new ProcessChannel(missing, [], cwd).start(run, file, false),
                    /ENOENT/
                );
                await fs.writeFile(
                    loader,
                    `cat('{"type":"add_result","test":"sample","result":"success"}\\n')\n` +
                        `cat('{"type":"end_test","test":"sample"}\\n')\n` +
                        `cat('{"type":"add_result","test":"later","result":"success"}')\n` +
                        `cat('last diagnostic', file=stderr())\nquit(status=7)`
                );
                await assert.rejects(
                    new ProcessChannel(executable, [loader], cwd).start(run, file, false),
                    /code 7/
                );
                assert.ok(output().includes("last diagnostic"));
                assert.deepEqual(states, [`passed ${child.id}`]);
            },
            { unsafeCleanup: true }
        );
    });
});

suite("DebugChannel", () => {
    function debugFixture(launch: (tracker: vscode.DebugAdapterTracker) => boolean) {
        const { run, file, child, states, output } = fixture();
        const folder = { uri: file.uri } as vscode.WorkspaceFolder;
        const loader = path.resolve("test loader.R");
        let factory: vscode.DebugAdapterTrackerFactory;
        let disposed = 0;
        const channel = new DebugChannel(folder, loader, {
            registerDebugAdapterTrackerFactory(type, trackerFactory) {
                assert.equal(type, "R-Debugger");
                factory = trackerFactory;
                return {
                    dispose() {
                        disposed++;
                    },
                };
            },
            async startDebugging(workspace, config) {
                assert.equal(workspace, folder);
                assert.equal((config as vscode.DebugConfiguration).file, loader);
                const trackerFor = (file: string) =>
                    factory.createDebugAdapterTracker({
                        configuration: { ...(config as vscode.DebugConfiguration), file },
                    } as unknown as vscode.DebugSession);
                assert.equal(await trackerFor(loader + ".other"), undefined);
                const tracker = await trackerFor(loader);
                if (!tracker) throw Error("No tracker for launched file");
                return launch(tracker);
            },
        });
        return {
            start: () => channel.start(run, file, false),
            child,
            states,
            output,
            disposed: () => disposed,
        };
    }

    test("drains split output on termination and disposes the tracker factory", async () => {
        const debug = debugFixture((tracker) => {
            const send = (category: string, output: string) =>
                tracker.onDidSendMessage!({
                    type: "event",
                    event: "output",
                    body: { category, output },
                });
            send("stdout", 'VSCODE_R_TEST:{"type":"add_');
            send("stderr", "diag");
            send("console", "ignored");
            send("stdout", 'result","test":"sample","result":"success"}\r');
            send("stdout", "\ntail");
            send("stderr", "nostic");
            tracker.onDidSendMessage!({ type: "event", event: "terminated" });
            return true;
        });
        await debug.start();
        assert.deepEqual(debug.states, [`passed ${debug.child.id}`]);
        assert.ok(debug.output().includes("tail\r\n"));
        assert.ok(debug.output().includes("diagnostic"));
        assert.ok(!debug.output().includes("ignored"));
        assert.equal(debug.disposed(), 1);
    });

    test("rejects failed launches and disposes the tracker factory", async () => {
        const refused = debugFixture(() => false);
        await assert.rejects(refused.start(), /did not start/);
        assert.equal(refused.disposed(), 1);
        const failed = debugFixture(() => {
            throw Error("launch failed");
        });
        await assert.rejects(failed.start(), /launch failed/);
        assert.equal(failed.disposed(), 1);
    });

    test("adapter errors and abnormal exits reject and dispose the tracker factory", async () => {
        const failed = debugFixture((tracker) => {
            tracker.onError!(Error("adapter failed"));
            return true;
        });
        await assert.rejects(failed.start(), /adapter failed/);
        assert.equal(failed.disposed(), 1);
        const exited = debugFixture((tracker) => {
            tracker.onExit!(1, undefined);
            return true;
        });
        await assert.rejects(exited.start(), /R debugger exited: 1/);
        assert.equal(exited.disposed(), 1);
    });

    test("nonzero R exit rejects on session stop without passing incomplete tests", async () => {
        const debug = debugFixture((tracker) => {
            tracker.onDidSendMessage!({
                type: "event",
                event: "output",
                body: {
                    category: "stdout",
                    output: '{"type":"add_result","test":"sample","result":"success"}\n',
                },
            });
            tracker.onDidSendMessage!({ type: "event", event: "exited", body: { exitCode: 7 } });
            tracker.onWillStopSession!();
            return true;
        });
        await assert.rejects(debug.start(), /code 7/);
        assert.deepEqual(debug.states, []);
        assert.equal(debug.disposed(), 1);
    });
});
