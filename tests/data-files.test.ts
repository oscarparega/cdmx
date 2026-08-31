import assert from "node:assert/strict";
import test from "node:test";
import { nullableDecimal, nullableInteger, nullableNumber, parentCandidateScore, selectParentCandidate, sourceText, transformGeometry, type ParentCandidate } from "../lib/data-files";

function candidate(values: Partial<ParentCandidate>): ParentCandidate {
  return { id: "candidate", sourceOrder: 0, calle: null, noExterno: null, colonia: null, codigoPos: null, superficie: null, usoDescri: null, ...values };
}

test("preserves source text and converts source NULL values", () => {
  assert.equal(sourceText("HABITACIONAL"), "HABITACIONAL");
  assert.equal(sourceText("Habitacional"), "Habitacional");
  assert.equal(sourceText("NULL"), null);
  assert.equal(nullableNumber("580.83"), 580.83);
  assert.equal(nullableDecimal(" 580.83 "), "580.83");
  assert.equal(nullableInteger("4"), 4);
});

test("scores an exterior-number and street-token match using cadastral hints", () => {
  const score = parentCandidateScore(candidate({ calle: "VIADUCTO MIGUEL ALEMAN", noExterno: "26", colonia: "NAPOLES", codigoPos: "03810" }), {
    calleNumero: "Avd. PRESIDENTE MIGUEL ALEMAN, 26", colonia: "NAPOLES", codigoPostal: "03810", supTerreno: null,
  });
  assert.equal(score, 90);
});

test("selects the address match as parent and leaves unrelated candidates additional", () => {
  const selected = selectParentCandidate([
    candidate({ id: "zamacoma", sourceOrder: 0, calle: "ZAMACOMA", noExterno: "24", usoDescri: "Habitacional" }),
    candidate({ id: "viaducto", sourceOrder: 1, calle: "VIADUCTO MIGUEL ALEMAN", noExterno: "26", usoDescri: "HABITACIONAL MIXTO" }),
  ], [{ calleNumero: "Avd. PRESIDENTE MIGUEL ALEMAN, 26", colonia: null, codigoPostal: null, supTerreno: null }]);
  assert.equal(selected.id, "viaducto");
});

test("uses plain Habitacional before source order when scores tie", () => {
  const selected = selectParentCandidate([
    candidate({ id: "mixed", sourceOrder: 0, calle: "EJE 6 SUR INDEPENDENCIA", noExterno: "26", usoDescri: "HABITACIONAL MIXTO" }),
    candidate({ id: "plain", sourceOrder: 1, calle: "EJE 6 SUR INDEPENDENCIA", noExterno: "26", usoDescri: "Habitacional" }),
  ], [{ calleNumero: "EJE 6 SUR INDEPENDENCIA 26", colonia: null, codigoPostal: null, supTerreno: null }]);
  assert.equal(selected.id, "plain");
});

test("transforms UTM geometry to longitude and latitude", () => {
  const wkt = 'PROJCS["WGS_1984_UTM_Zone_14N",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000],PARAMETER["False_Northing",0],PARAMETER["Central_Meridian",-99],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0],UNIT["Meter",1]]';
  const result = transformGeometry({ type: "Point", coordinates: [482000, 2143000] }, wkt);
  const [longitude, latitude] = result.coordinates as number[];
  assert.ok(longitude > -99.3 && longitude < -99);
  assert.ok(latitude > 19.2 && latitude < 19.5);
});
