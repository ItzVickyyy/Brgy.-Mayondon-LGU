// Unit tests for the photo zoom and position limits (pure, no browser pages).
import { expect, test } from "@playwright/test"
import { fitView, PHOTO_MAX_ZOOM } from "../src/lib/photo-framing"

test.describe("fitView", () => {
  test("keeps an unzoomed photo centred", () => {
    expect(fitView({ zoom: 1, x: 0.4, y: -0.4 })).toEqual({
      zoom: 1,
      x: 0,
      y: 0,
    })
  })

  test("limits the shift so the photo always covers the frame", () => {
    // At zoom 2 the picture may move by half a frame in each direction, no more.
    expect(fitView({ zoom: 2, x: 0.9, y: -0.9 })).toEqual({
      zoom: 2,
      x: 0.5,
      y: -0.5,
    })
    expect(fitView({ zoom: 2, x: 0.2, y: 0.1 })).toEqual({
      zoom: 2,
      x: 0.2,
      y: 0.1,
    })
  })

  test("limits the zoom to 1 .. the maximum", () => {
    expect(fitView({ zoom: 0.5, x: 0, y: 0 }).zoom).toBe(1)
    expect(fitView({ zoom: 99, x: 0, y: 0 }).zoom).toBe(PHOTO_MAX_ZOOM)
  })

  test("pulls the shift in when the zoom is lowered", () => {
    const zoomedOut = fitView({ zoom: 1.5, x: 0.5, y: 0 })
    expect(zoomedOut.x).toBe(0.25)
  })
})
