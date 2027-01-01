/** Where a diagram's geometry came from, as the caption under it says. Only a map taken straight from OpenStreetMap
 *  is "from OpenStreetMap"; one a person drew or corrected in GS2 is a course diagram (it may still build on
 *  OpenStreetMap features, so the credit stays). */
export const diagramCredit = (provenance?: string | null): string =>
  !provenance || provenance === "osm" || provenance === "auto" ? "Diagram from OpenStreetMap" : "Course diagram mapped in GS2 (may include © OpenStreetMap data)";
