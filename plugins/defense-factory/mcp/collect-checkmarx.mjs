import { readFile } from "node:fs/promises";
import { dirname } from "node:path";
import Module from "node:module";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync } from "node:zlib";

const compressedRuntime = await readFile(new URL("./collect-checkmarx.mjs.br", import.meta.url));
const runtimeSource = brotliDecompressSync(compressedRuntime).toString("utf8");
const loaderPath = fileURLToPath(import.meta.url);
const runtimeModule = new Module(loaderPath);
runtimeModule.filename = loaderPath;
runtimeModule.paths = Module._nodeModulePaths(dirname(loaderPath));
runtimeModule._compile(runtimeSource, loaderPath);
export default runtimeModule.exports;
