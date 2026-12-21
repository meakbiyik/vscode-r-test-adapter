import { expect } from "chai";
import { testEnvironment } from "../../src/environment";

suite("testEnvironment", () => {
    test("inherits variables and applies literal strings only to this run", () => {
        const inherited = Object.freeze({ KEEP: "yes", CHANGE: "before" });
        const literal = `a b $HOME %PATH% '" & ;`;
        const env = testEnvironment({ CHANGE: "", EXTRA: literal }, inherited);
        expect(env).to.deep.equal({ KEEP: "yes", CHANGE: "", EXTRA: literal });
        expect(testEnvironment({}, inherited)).to.deep.equal(inherited);
    });

    test("ignores malformed settings and invalid entries", () => {
        for (const invalid of [undefined, null, "text", ["value"]]) {
            expect(testEnvironment(invalid, {})).to.deep.equal({});
        }
        const overrides = { A: 1, B: false, C: null, "": "x", "A=B": "x", D: "\0", E: "ok" };
        expect(testEnvironment(overrides, { A: "keep" })).to.deep.equal({ A: "keep", E: "ok" });
    });

    test("matches variable names case-insensitively only on Windows", () => {
        const env = testEnvironment({ PATH: "new" }, { Path: "old" });
        expect(env).to.deep.equal(process.platform === "win32"
            ? { Path: "new" }
            : { Path: "old", PATH: "new" });
    });
});
