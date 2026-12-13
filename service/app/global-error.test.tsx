// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act } from "react-dom/test-utils"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"

import GlobalError from "./global-error"

// next/font only runs inside the Next compiler; stand in for the shared font variables.
vi.mock("./fonts", () => ({ DS_FONT_VARIABLES: "font-a font-b" }))

// React 18 の act() 実行環境フラグ。
// @ts-expect-error テスト実行環境専用のグローバルフラグ
globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe("GlobalError", () => {
    let container: HTMLDivElement
    let root: Root

    beforeEach(() => {
        container = document.createElement("div")
        document.body.appendChild(container)
        root = createRoot(container)
    })

    afterEach(() => {
        act(() => {
            root.unmount()
        })
        container.remove()
        vi.restoreAllMocks()
    })

    it("error / reset プロップを受け取り、自前の <html><body> を持ってレンダリングされる", () => {
        const error = Object.assign(new Error("boom"), { digest: "abc123" })
        const reset = vi.fn()

        act(() => {
            root.render(<GlobalError error={error} reset={reset} />)
        })

        // ルートレイアウトを置き換えるため、コンポーネント自身が html/body を描画する。
        // React 19 はクライアント描画で <html>/<body> を document 側の要素へ割り当て、
        // container の中には置かないため、描画結果のマークアップで確かめる。
        const markup = renderToStaticMarkup(<GlobalError error={error} reset={reset} />)
        expect(markup).toMatch(/^<html\b/)
        expect(markup).toMatch(/<body\b/)
        expect(container.textContent).toContain("問題が発生しました")
        // digest が渡された場合は Error ID として表示される。
        expect(container.textContent).toContain("abc123")
    })

    it("<html> にルートレイアウトと同じ書体の変数とテーマを付け、テーマの起動スクリプトを持つ", () => {
        const markup = renderToStaticMarkup(<GlobalError error={new Error("boom")} reset={vi.fn()} />)
        const htmlTag = markup.match(/^<html\b[^>]*>/)?.[0] ?? ""

        expect(htmlTag).toContain('class="font-a font-b"')
        expect(htmlTag).toContain('data-theme="dark"')
        expect(markup).toMatch(/<head><script>[^<]*localStorage/)
    })

    it("再試行ボタンのクリックで reset() が呼ばれる", () => {
        const error: Error & { digest?: string } = new Error("boom")
        const reset = vi.fn()

        act(() => {
            root.render(<GlobalError error={error} reset={reset} />)
        })

        const button = container.querySelector("button")
        expect(button).not.toBeNull()

        act(() => {
            button?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
        })

        expect(reset).toHaveBeenCalledTimes(1)
    })
})
