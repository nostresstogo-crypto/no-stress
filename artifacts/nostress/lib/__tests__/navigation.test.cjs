const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function harness(canDismiss = true) {
  const calls = [];
  const router = {
    canDismiss: () => canDismiss,
    dismissAll: () => calls.push(["dismissAll"]),
    dismiss: () => calls.push(["dismiss"]),
    replace: href => calls.push(["replace", href]),
    push: href => calls.push(["push", href]),
  };
  const source = fs.readFileSync(path.join(__dirname, "../navigation.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    require: name => {
      if (name === "react-native") return { Platform: { OS: "android" } };
      if (name === "expo-router") return { router };
      throw new Error(`Unexpected import: ${name}`);
    },
    setTimeout: () => { throw new Error("Navigation must not depend on a timer"); },
  });
  return { calls, navigation: exports };
}

test("successful auth returns to existing tabs with a single stack action", () => {
  const { calls, navigation } = harness();
  navigation.dismissAllAndGoHome();
  assert.deepEqual(calls, [["dismissAll"]]);
});

test("auth opened without history navigates home instead of silently doing nothing", () => {
  const { calls, navigation } = harness(false);
  navigation.dismissAllAndGoHome();
  assert.deepEqual(calls, [["replace", "/(tabs)"]]);
});

test("OTP navigation pushes directly without dismissing or replacing tabs", () => {
  const { calls, navigation } = harness();
  navigation.dismissAndReplace({ pathname: "/verify-email", params: { role: "user" } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "push");
  assert.equal(calls[0][1].pathname, "/verify-email");
  assert.equal(calls[0][1].params.role, "user");
});
