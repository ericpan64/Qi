import { describe, expect, it } from "vitest"
import { withBaseHref } from "./base-href"

describe("withBaseHref", () => {
  it("puts the base right after <head>", () => {
    expect(withBaseHref("<html><head><title>x</title></head></html>", "https://a.dev/p/")).toBe(
      '<html><head><base href="https://a.dev/p/"><title>x</title></head></html>',
    )
  })

  it("replaces a base the page already had", () => {
    expect(withBaseHref('<head><base href="/rel/"></head>', "https://a.dev/")).toBe(
      '<head><base href="https://a.dev/"></head>',
    )
  })

  it("escapes the URL and handles a page with no head", () => {
    expect(withBaseHref("<p>hi</p>", 'https://a.dev/?a=1&b="2"')).toBe(
      '<base href="https://a.dev/?a=1&amp;b=&quot;2&quot;"><p>hi</p>',
    )
  })

  it("leaves the page alone without a URL", () => {
    expect(withBaseHref("<head></head>", "")).toBe("<head></head>")
  })
})
