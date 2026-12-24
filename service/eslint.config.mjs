import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import prettier from "eslint-config-prettier/flat"
import importPlugin from "eslint-plugin-import"
import react from "eslint-plugin-react"

// three と、それを読む scene.ts・game.ts を普通の import で読むと、ブラウザーへ最初に渡すコードに three が入る。
// 型だけの import と import() は残らないので止めない。selector の中の "/" は \u002F と書く。
const restrictImports = (...sources) => ({
    "no-restricted-syntax": [
        "error",
        ...sources.flatMap(({ pattern, message }) =>
            [
                "ImportDeclaration[importKind!='type']",
                "ExportNamedDeclaration[exportKind!='type']",
                "ExportAllDeclaration[exportKind!='type']",
            ].map((node) => ({ selector: `${node}[source.value=/${pattern}/]`, message }))
        ),
    ],
})
const THREE = { pattern: "^three(\\u002F|$)", message: "three は components/walk/scene.ts だけが読む。" }
const WALK = {
    pattern: "(^|\\u002F)walk\\u002F(scene|game)(\\.ts)?$",
    message: "components/walk の scene・game は import type か import() で読む。",
}
const SIBLING = { pattern: "^\\.\\.?\\u002F(scene|game)(\\.ts)?$", message: WALK.message }
const TESTS = ["**/__tests__/**", "**/*.test.{ts,tsx}"]

// Next.js 16 で `next lint` が削除されたため、.eslintrc.json を
// flat config へ移行したもの。ルールの内容は移行前と同じ。
const eslintConfig = defineConfig([
    ...nextVitals,
    prettier,
    {
        files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
        plugins: {
            import: importPlugin,
            react,
        },
        rules: {
            "import/no-unresolved": "off",
            "import/named": "off",
            "import/namespace": "off",
            "import/default": "off",
            "import/export": "error",
            "no-multiple-empty-lines": ["error", { max: 1 }],
            "react/jsx-indent": ["error", 4],
            "react/jsx-indent-props": ["error", 4],
        },
    },
    // 後の設定は前の設定を置き換えるので、毎回すべて並べる
    {
        files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
        ignores: TESTS,
        rules: restrictImports(THREE, WALK),
    },
    {
        files: ["components/walk/**"],
        ignores: [...TESTS, "components/walk/game.ts"],
        rules: restrictImports(THREE, WALK, SIBLING),
    },
    {
        files: ["components/walk/scene.ts"],
        rules: restrictImports(WALK, SIBLING),
    },
    // `next lint` は対象ディレクトリを限定していたが、ESLint CLI はリポジトリ全体を
    // 走査するため、ビルド生成物（.gitignore と同じ範囲）を明示的に除外する。
    globalIgnores([
        ".next/**",
        "out/**",
        "build/**",
        "coverage/**",
        ".open-next/**",
        ".wrangler/**",
        "next-env.d.ts",
    ]),
])

export default eslintConfig
