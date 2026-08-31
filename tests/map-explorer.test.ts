import assert from "node:assert/strict";
import test from "node:test";
import { OSM_RASTER_SOURCE, surfaceBandColor } from "../components/map-explorer/config";
import { sourceValue } from "../components/map-explorer/formatters";

test("assigns exact surface boundaries to the lower band", () => {
  assert.equal(surfaceBandColor(null), "#8f918b");
  assert.equal(surfaceBandColor(99.99), "#edf4d2");
  assert.equal(surfaceBandColor(100), "#d9ef4c");
  assert.equal(surfaceBandColor(200), "#d9ef4c");
  assert.equal(surfaceBandColor(200.01), "#e2c84d");
  assert.equal(surfaceBandColor(300), "#e2c84d");
  assert.equal(surfaceBandColor(400), "#dda646");
  assert.equal(surfaceBandColor(500), "#cf6b4f");
  assert.equal(surfaceBandColor(500.01), "#a63d40");
});

test("shows raw text without merging capitalization variants", () => {
  assert.equal(sourceValue("Habitacional"), "Habitacional");
  assert.equal(sourceValue("HABITACIONAL"), "HABITACIONAL");
  assert.equal(sourceValue(null), "—");
});

test("does not request OpenStreetMap tiles above its supported zoom", () => {
  assert.equal(OSM_RASTER_SOURCE.maxzoom, 19);
});
