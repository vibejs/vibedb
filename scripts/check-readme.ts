import { readFileSync } from "node:fs";

// The TypeScript blocks of README.md are files of the example, which CI type-checks and tests.
const readme = readFileSync("README.md", "utf8");
const blocks = [...readme.matchAll(/^```ts\n\/\/ (\S+)\n([\s\S]*?)^```$/gm)];
if (blocks.length !== readme.split("```ts\n").length - 1) {
  throw new Error("A ts block of README.md does not start with the comment `// <file>`.");
}
for (const [, file, code] of blocks) {
  if (readFileSync(`examples/notes/${file}`, "utf8") !== code) {
    throw new Error(`README.md differs from examples/notes/${file}.`);
  }
}

// In node_modules there are only the published files.
const { files } = JSON.parse(readFileSync("package.json", "utf8")) as { files: string[] };
for (const [, link] of readme.matchAll(/\]\((?!https:)([^)]+)\)/g)) {
  if (!files.includes(link.split("/")[0])) {
    throw new Error(`README.md links to ${link}, which is not in the package.`);
  }
}
