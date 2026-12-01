const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const vm = require("node:vm");

// Execute the actual JSX condition, not a copied version of the predicate.
const source = fs.readFileSync(path.join(__dirname, "../../app/(tabs)/account.tsx"), "utf8");
const tree = ts.createSourceFile("account.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let condition;
function visit(node) {
  if (ts.isJsxExpression(node) && node.expression
    && /^!*selectedCity\s*&&/.test(node.expression.getText(tree))
    && node.expression.getText(tree).includes("nearbyEventsCount")) {
    condition = node.expression.getText(tree);
    return;
  }
  ts.forEachChild(node, visit);
}
visit(tree);
assert.ok(condition, "Nearby alerts JSX condition must exist");
const { outputText } = ts.transpileModule(`const result = (${condition});`, {
  compilerOptions: { jsx: ts.JsxEmit.React },
  fileName: "condition.tsx",
});
function render(selectedCity, nearbyEventsCount = 2, locationNotificationsEnabled = true) {
  const context = {
    selectedCity, nearbyEventsCount, locationNotificationsEnabled,
    fr: true, C: { lavender: "purple" }, Text: "Text",
    React: { createElement: (type, props, ...children) => ({ type, children }) },
  };
  return vm.runInNewContext(`${outputText}\nresult;`, context);
}

test("a user without a selected city never renders raw text inside the profile View", () => {
  assert.equal(render(""), false);
});
test("nearby alerts remain hidden with no events or notifications disabled", () => {
  assert.equal(render("Lomé", 0), false);
  assert.equal(render("Lomé", 2, false), false);
});
test("nearby alerts still render their text when a city and events are available", () => {
  const result = render("Lomé");
  assert.equal(result.type, "Text");
  assert.equal(result.children[0], "2 événements à Lomé");
});
