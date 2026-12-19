#!/usr/bin/env node
process.argv.splice(2, 0, "onbrand-check");
await import("./kitgrab.js");
