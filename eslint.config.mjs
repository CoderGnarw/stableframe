// ESLint flat config for StableFrame.
// Includes a copy rule that rejects em dash characters (U+2014) in source,
// because product copy must use commas, colons, parentheses, or hyphens.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

const noEmDash = {
  selector: "Literal[value=/\u2014/]",
  message:
    "Em dashes are not allowed in StableFrame copy. Use commas, colons, parentheses, or hyphens.",
};

const noEmDashTemplate = {
  selector: "TemplateElement[value.raw=/\u2014/]",
  message:
    "Em dashes are not allowed in StableFrame copy. Use commas, colons, parentheses, or hyphens.",
};

export default tseslint.config(
  {
    ignores: [
      "node_modules/**",
      "dist/**",
      "dist-electron/**",
      "release/**",
      "coverage/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "error",
      "no-restricted-syntax": ["error", noEmDash, noEmDashTemplate],
      "no-console": ["error", { allow: ["warn", "error"] }],
      eqeqeq: ["error", "smart"],
      "prefer-const": "error",
      "no-var": "error",
    },
  },
  {
    files: ["vite.config.ts", "eslint.config.js", "tests/**/*.ts"],
    rules: {
      "no-console": "off",
    },
  },
);
