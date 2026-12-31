import { test } from "node:test";
import assert from "node:assert/strict";
import { filterVendorNames, lastCategoryFor, mergeVendorNames } from "../lib/vendor-names";

const history = [
  { vendor_name: "wix ", category_id: "new" },
  { vendor_name: "Kook", category_id: "k" },
  { vendor_name: "Wix", category_id: "old" },
  { vendor_name: null, category_id: "x" },
];

test("merges both lists once, keeping the vendor list spelling", () => {
  assert.deepEqual(mergeVendorNames(["Wix", "UPS"], history), ["Kook", "UPS", "Wix"]);
});

test("exact match first, then starts with, then contains", () => {
  assert.deepEqual(filterVendorNames(["Twilio", "Wispr", "Wix"], "wi"), ["Wispr", "Wix", "Twilio"]);
  assert.deepEqual(filterVendorNames(["Ruby Tuesday", "Ruby"], "ruby"), ["Ruby", "Ruby Tuesday"]);
});

test("uses the newest category for a vendor", () => {
  assert.deepEqual(lastCategoryFor("WIX", history), "new");
  assert.deepEqual(lastCategoryFor("Nobody", history), "");
});
