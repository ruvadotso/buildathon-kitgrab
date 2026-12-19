#!/usr/bin/env node
import { main } from "../src/cli.ts";
main(process.argv.slice(2)).catch((e) => {
  console.error(
    "kitgrab:",
    String(e.message)
      .replace(/[\x00-\x1f]/g, " ")
      .slice(0, 260),
  );
  process.exitCode = 1;
});
