// [CLEAN8] The app version, shown in one place only: Settings (Account) › About. It used to appear twice: the menu
// drawer ("GS2 · Green Side Strokes v168") and "Build …" at the foot of every Account subpage.
export const APP_VERSION = "v168";
export function buildId(): string { return typeof __BUILD_ID__ !== "undefined" ? __BUILD_ID__ : "dev"; }
