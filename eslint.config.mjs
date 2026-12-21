import tseslint from "typescript-eslint";

// Every Playwright action and assertion returns a promise. Without `await`,
// the step runs alongside the steps after it instead of where it is written.
export default [
  {
    files: ["packages/web/tests/e2e/**/*.ts"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "@typescript-eslint/no-floating-promises": [
        "error",
        { ignoreVoid: false },
      ],
    },
  },
];
