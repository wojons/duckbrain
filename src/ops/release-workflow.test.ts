import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

type WorkflowStep = {
  name?: string;
  run?: string;
  env: Record<string, string | undefined>;
};

type ParsedWorkflow = {
  on: { push: { tags: string[] } };
  jobs: { release: { steps: WorkflowStep[] } };
};

// GitHub's unquoted `on` mapping key: parsed with YAML 1.1 semantics (the
// legacy behavior PyYAML's safe_load used, now a local JS dependency instead
// of a shell-out), it lands as a boolean-true key. Rebind it under the string
// key before the assertions, mirroring the old normalization.
function normalizeGitHubOnKey(workflow: ParsedWorkflow): ParsedWorkflow {
  const legacyKeyed = (workflow as Record<string, unknown>)["true"];
  if (legacyKeyed !== undefined) {
    workflow.on = legacyKeyed as ParsedWorkflow["on"];
    delete (workflow as Record<string, unknown>)["true"];
  }
  return workflow;
}

function readReleaseWorkflow(): ParsedWorkflow {
  return normalizeGitHubOnKey(
    parse(readFileSync(".github/workflows/release.yml", "utf8"), { version: "1.1" }) as ParsedWorkflow,
  );
}

describe("release workflow", () => {
  it("parses and wires npm publication to version tag pushes", () => {
    const workflow = readReleaseWorkflow();
    expect(workflow.on.push.tags).toContain("v*");
    const steps = workflow.jobs.release.steps as [WorkflowStep, ...WorkflowStep[]];
    const build = steps.findIndex((step: { name?: string }) => step.name === "Build CLI for npm package");
    const publish = steps.findIndex((step: { name?: string }) => step.name === "Publish package to npm");
    expect(build).toBeGreaterThanOrEqual(0);
    expect(publish).toBeGreaterThan(build);
    expect(steps[build].run).toContain("pnpm run build:cli");
    expect(steps[publish].env.NODE_AUTH_TOKEN).toBe("${{ secrets.NPM_TOKEN }}");
    expect(steps[publish].run).toContain("npm publish --access public");
    expect(steps[publish].run).toContain('"v$version"');
  });
});
