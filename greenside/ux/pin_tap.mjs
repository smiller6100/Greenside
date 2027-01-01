// Place a pin on the capture map the way a golfer does: tap the spot, and tap it again while nothing has appeared yet.
// The "Save hole" panel is on the screen before the map can take a tap, so one single tap can fall on a map that is still
// starting. Answers whether "Save hole" became usable; it never saves.
const usable = () => { const b = document.querySelector(".cap-save"); return !!b && !b.disabled; };
export async function tapPin(pg, fx, fy, tries = 16) {
  for (let i = 0; i < tries; i++) {
    const box = await pg.locator(".glmap-wrap, .glmap, .maplibregl-map").first().boundingBox().catch(() => null);
    if (box) await pg.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    if (await pg.waitForFunction(usable, null, { timeout: 1000 }).then(() => true).catch(() => false)) return true;
  }
  return false;
}
