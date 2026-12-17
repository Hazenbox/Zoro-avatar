import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts", react: "src/react.tsx" },
  format: ["esm"],
  dts: true,
  splitting: true,
  // No source maps in the package: it ships the readable ESM build as it is.
  sourcemap: false,
  clean: true,
  target: "es2022",
  external: ["react"],
});
