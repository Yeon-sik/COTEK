import { expect, it } from "vitest";
import { addEntrySources } from "./prepare-ios-entries.mjs";

const template = `targetTemplates:
  app:
    sources:
      - path: Sources
targets:
  note_iOS:
    platform: iOS
    sources:
      - path: Sources
      - path: Externals
      - path: note_iOS
    settings:
      base:
        ENABLE_BITCODE: false
        ARCHS: [arm64]
`;

it.each(["\n", "\r\n"])("adds the App Intents to the application once across repeated setup/build", newline => {
  const project = template.replaceAll("\n", newline);
  const patched = addEntrySources(project);
  expect(addEntrySources(patched)).toBe(patched);
  expect(patched.split("\ntargets:")[0]).toBe(project.split("\ntargets:")[0]);
  expect(patched).toContain("- path: ../../ios");
  expect(patched).toContain('excludes: ["**/*.a"]');
  expect(patched).toContain('SWIFT_OBJC_BRIDGING_HEADER: "$(PROJECT_DIR)/../../ios/PersonalOSEntries.h"');
});
