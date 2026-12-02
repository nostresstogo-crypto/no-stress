const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { stripTypeScriptTypes } = require("node:module");

const source = fs.readFileSync(path.join(__dirname, "../apiBase.ts"), "utf8");
const script = new vm.Script(stripTypeScriptTypes(source
  .replace('import Constants from "expo-constants";', "const Constants = __constants;")
  .replace(/^export /gm, "")) + "\n({ API_BASE, WEB_BASE });");

function resolve(env = {}, extra = {}) {
  return script.runInNewContext({
    process: { env },
    __constants: { expoConfig: { extra } },
    console: { log() {} },
  });
}

test("public addresses use Expo's statically inlineable environment syntax", () => {
  assert.match(source, /process\.env\.EXPO_PUBLIC_API_BASE/);
  assert.match(source, /process\.env\.EXPO_PUBLIC_WEB_BASE/);
  assert.doesNotMatch(source.replace(/^\s*\/\/.*$/gm, ""), /process\.env\s*\[/);
});

test("production and test builds retain their own API address", () => {
  for (const base of ["https://api.no-stress.net/api", "https://test.api.no-stress.net/api"]) {
    assert.equal(resolve({ EXPO_PUBLIC_API_BASE: base }).API_BASE, base);
  }
});

test("explicit addresses take priority and remove whitespace and trailing slashes", () => {
  const result = resolve({
    EXPO_PUBLIC_API_BASE: " https://api.example/api/// ",
    EXPO_PUBLIC_WEB_BASE: "https://web.example/",
    EXPO_PUBLIC_DOMAIN: "preview.example",
  }, { apiBase: "https://old.example/api", webBase: "https://old.example" });
  assert.equal(result.API_BASE, "https://api.example/api");
  assert.equal(result.WEB_BASE, "https://web.example");
});

test("existing manifests with extra addresses remain supported", () => {
  const result = resolve({}, { apiBase: "https://legacy.example/api/", webBase: "https://legacy.example/" });
  assert.equal(result.API_BASE, "https://legacy.example/api");
  assert.equal(result.WEB_BASE, "https://legacy.example");
});

test("Replit previews retain their API and website paths", () => {
  const result = resolve({ EXPO_PUBLIC_DOMAIN: "preview.example" });
  assert.equal(result.API_BASE, "https://preview.example/api");
  assert.equal(result.WEB_BASE, "https://preview.example/nostress-web");
});

test("local development fallback is preserved", () => {
  const result = resolve();
  assert.equal(result.API_BASE, "http://localhost:8080/api");
  assert.equal(result.WEB_BASE, "http://localhost:8080/nostress-web");
});
