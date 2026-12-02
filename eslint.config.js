// @ts-check
const eslint = require("@eslint/js");
const { defineConfig } = require("eslint/config");
const tseslint = require("typescript-eslint");
const angular = require("angular-eslint");

module.exports = defineConfig([
  {
    files: ["**/*.ts"],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.stylistic,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      // Formly's models and fields are untyped (the editor's items are
      // read by key): `any` is how they're written here.
      "@typescript-eslint/no-explicit-any": "off",
      // Style: types and interfaces both, `T[]` and `Array<T>` both.
      "@typescript-eslint/consistent-type-definitions": "off",
      "@typescript-eslint/array-type": "off",
      // Components use Eager change detection on purpose (the Angular 22
      // migration kept the behaviour from before); OnPush is a change of
      // its own.
      "@angular-eslint/prefer-on-push-component-change-detection": "off",
      // `_`-prefixed: unused on purpose (a parameter a signature needs).
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrors: "none",
          ignoreRestSiblings: true,
        },
      ],
      // `.catch(() => {})` and `catch {}`: errors left alone on purpose
      // (storage that can't be used, a promise nobody waits for), and
      // no-op placeholders.
      "@typescript-eslint/no-empty-function": "off",
      "no-empty": ["error", { allowEmptyCatch: true }],
      // A spec imported by another is loaded once for both (in a Vitest
      // worker running several files) and loses its tests: shared test
      // helpers go in a `.testing.ts` file.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/*.spec"],
              message: "Move shared test helpers to a .testing.ts file.",
            },
          ],
        },
      ],
      "@angular-eslint/directive-selector": [
        "error",
        {
          type: "attribute",
          prefix: "app",
          style: "camelCase",
        },
      ],
      "@angular-eslint/component-selector": [
        "error",
        {
          type: "element",
          prefix: "app",
          style: "kebab-case",
        },
      ],
    },
  },
  {
    files: ["**/*.html"],
    extends: [
      angular.configs.templateRecommended,
      angular.configs.templateAccessibility,
    ],
    rules: {},
  },
]);
