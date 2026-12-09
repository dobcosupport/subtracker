import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "../worker/nj-pwc/node_modules/playwright");
const source = fs.readFileSync(new URL("../src/components/contractors/ContractorProjectAssignments.tsx", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../src/components/contractors/ContractorProjectAssignments.module.css", import.meta.url), "utf8");
const classes = new Proxy({}, { get: (_, key) => `assignment-${key}` });
let state = [], hook = 0, refs = [], refHook = 0;
const loaded = { exports: {} };
new Function("require", "module", "exports", ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2017 },
}).outputText)((name) => {
  if (name.endsWith(".module.css")) return { __esModule: true, default: classes };
  if (name === "react-dom") return { createPortal: (element) => element };
  if (name === "react") return {
    useEffect() {},
    useRef(initial) { return refs[refHook++] ??= { current: initial }; },
    useState(initial) {
      const index = hook++;
      if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial;
      return [state[index], value => { state[index] = typeof value === "function" ? value(state[index]) : value; }];
    },
  };
  return require(name);
}, loaded, loaded.exports);
const numbers = ["23-10B", "23-008", "21-004", "23-2B", "20-005", "23-007", "23-10A", "23-2A",
  "24-101", "24-015", "25-001", "22-001", "17-003", ...Array.from({ length: 16 }, (_, index) => `26-${String(index + 1).padStart(3, "0")}`)];
const projects = Object.freeze(numbers.map((project_number, index) => Object.freeze({
  id: index + 1, project_number, project_name: `Synthetic project ${project_number}`, status: "Active",
})));
const combinations = [["MANUAL"], ["MYCOI"], ["PROCORE"], ["MYCOI", "MANUAL"], ["PROCORE", "MANUAL"], ["PROCORE", "MYCOI"], ["PROCORE", "MYCOI", "MANUAL", "MERGE"]];
const assignments = Object.freeze(combinations.map((sources, index) => Object.freeze({
  id: index + 1, project_id: index + 1, active: true, projects: projects[index],
  manual_owned: sources.includes("MANUAL"), ownership_sources: Object.freeze(sources),
})));
const before = JSON.stringify({ projects, assignments });
const saves = [];
const controls = combinations.flatMap((sources, index) => sources.map(source => ({ project_id: index + 1, source, present: true, excluded: false, revision: 1 })));
controls.push({ project_id: 8, source: "PROCORE", present: true, excluded: true, revision: 1 },
  { project_id: 8, source: "MYCOI", present: false, excluded: true, revision: 1 });
let fail = false;
const props = { contractorName: "Isolated fixture", projects, assignments, canAdd: true, canEdit: true, onLoadControls: async () => ({ assignments, controls }),
  onSave: async (...args) => { saves.push(args); if (fail) throw new Error("Synthetic save denied"); } };
const render = () => { hook = 0; refHook = 0; return loaded.exports.default(props); };
const elements = (node, type) => Array.isArray(node) ? node.flatMap(item => elements(item, type))
  : node?.props ? [...(node.type === type ? [node] : []), ...elements(node.props.children, type)] : [];
const text = node => Array.isArray(node) ? node.map(text).join("") : node?.props ? text(node.props.children) : String(node ?? "");
const previousDocument = globalThis.document, previousWindow = globalThis.window;
globalThis.document = { body: {} };
const confirmations = [];
globalThis.window = { confirm(message) { confirmations.push(message); return false; } };
let markup;
try {
  let tree = render();
  assert.equal(elements(tree, "input").filter(input => input.props.type === "checkbox").length, 0, "Normal workspace is read-only");
  assert.match(text(tree), /7 Active Projects/);
  elements(tree, "button").find(button => text(button) === "Manage Project Assignments").props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  tree = render();
  const modal = elements(tree, "dialog")[0];
  assert.match(text(modal), /Excluded sources remain excluded during imports/);
  assert.deepEqual(elements(modal, "button").slice(-2).map(text), ["Cancel", "Save Changes"]);
  const labels = elements(modal, "input").filter(input => input.props.type === "checkbox" && input.props["aria-label"].startsWith("MANUAL "));
  assert.deepEqual(labels.map(input => input.props["aria-label"].slice(7)), [...numbers].sort((a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" })));
  const lastManual = labels.find(input => input.props["aria-label"] === `MANUAL ${projects[0].project_number}`);
  lastManual.props.onChange();
  assert.equal(saves.length, 0, "Checkbox changes do not save");
  elements(render(), "button").find(button => text(button) === "Save Changes").props.onClick();
  assert.equal(saves.length, 0, `Cancel last-source confirmation makes no mutation: ${JSON.stringify(saves)}; confirmations: ${JSON.stringify(confirmations)}`);
  assert.equal(elements(render(), "input").find(input => input.props["aria-label"] === `MANUAL ${projects[0].project_number}`).props.checked, false);
  elements(render(), "button").find(button => text(button) === "Cancel").props.onClick();
  assert.ok(elements(render(), "dialog").length, "Canceling the unsaved-changes warning keeps the dialog open");
  globalThis.window.confirm = message => { confirmations.push(message); return true; };
  elements(render(), "button").find(button => text(button) === "Save Changes").props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(saves.length, 1);
  assert.equal(saves[0][1], true);
  assert.deepEqual(saves[0][0][0].changes, [{ source: "MANUAL", included: false }]);
  assert.match(text(render()), /Assignment changes saved/);
  const restored = elements(render(), "input").find(item => item.props["aria-label"] === `PROCORE ${projects[7].project_number}`);
  assert.equal(restored.props.disabled, false, "Excluded source with current evidence can be restored after the assignment ended");
  restored.props.onChange();
  const unavailable = elements(render(), "input").find(item => item.props["aria-label"] === `MYCOI ${projects[7].project_number}`);
  assert.equal(unavailable.props.disabled, false, "An employee can explicitly clear an exclusion without current evidence");
  unavailable.props.onChange();
  assert.equal(saves.length, 1, "Multiple checkbox edits remain local");
  props.canAdd = false; props.canEdit = false;
  assert.ok(elements(render(), "input").filter(item => item.props.type === "checkbox").every(item => item.props.disabled),
    "Employees without project Add/Edit cannot change sources");
  props.canAdd = true; props.canEdit = true;
  fail = true;
  elements(render(), "button").find(button => text(button) === "Save Changes").props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(text(render()), /Synthetic save denied/);
  assert.match(confirmations.at(-1), /no assignment will be created/i);
  assert.equal(elements(render(), "input").find(item => item.props["aria-label"] === `MYCOI ${projects[7].project_number}`).props.checked, true,
    "Failed save preserves the user's selection");
  fail = false;
  elements(render(), "button").find(button => text(button) === "Save Changes").props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(saves.at(-1)[0].length, 1, "Only the edited project is saved");
  assert.equal(saves.at(-1)[0][0].changes.length, 2, "Both changed sources are included");
  assert.equal(loaded.exports.projectOwnership({ ownership_sources: ["MYCOI", "MANUAL"] }), "BOTH");
  assert.equal(loaded.exports.projectOwnership({ ownership_sources: ["PROCORE", "MYCOI", "MANUAL"] }), "MANUAL + MYCOI + PROCORE");
  assert.equal(JSON.stringify({ projects, assignments }), before, "Frozen inputs and ownership remain unchanged");
  elements(render(), "button").find(button => text(button) === "Cancel").props.onClick();
  markup = renderToStaticMarkup(render());
} finally {
  if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
  if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
}
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.route("**/*", route => route.abort());
  const componentCss = css.replace(/\.([a-zA-Z][\w-]*)/g, ".assignment-$1");
  for (const width of [1536, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.setContent(`<style>body{margin:0;padding:16px;box-sizing:border-box}*{box-sizing:border-box}${componentCss}</style>${markup}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `No horizontal page overflow at ${width}px`);
    assert.equal(await page.locator(".assignment-assignmentRow").count(), 7);
    for (const badge of await page.locator(".assignment-source").all()) {
      const bounds = await badge.boundingBox();
      assert.ok(bounds.width > 0 && bounds.width < width);
    }
  }
  console.log("PASS: draft-only edits, confirmation, unsaved cancellation, changed-only batch, save failure retention and responsive layout; isolated with no network/database access.");
} finally { await browser.close(); }
