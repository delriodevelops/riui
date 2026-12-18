// Lets `node --test` run TypeScript that uses the "@/" alias and extensionless imports.
import { register } from "node:module";
register("./resolve.mjs", import.meta.url);
