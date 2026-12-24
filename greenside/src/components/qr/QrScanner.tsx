// Workstream G — scan a GS2 code with the phone's camera, inside the app. Opened from the existing Join panel.
//   * The camera is asked for only when the golfer opens this sheet; frames are decoded on the device and never
//     leave it. The camera is released the moment the sheet closes or a code is accepted.
//   * No camera, or permission refused: the sheet says so plainly and the code / link field below still works.
//   * Only a GS2 link is opened (src/lib/gs2Link.ts). Anything else is refused with a message and scanning continues.
import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, ChevronRight } from "lucide-react";
import { Sheet } from "../ui/Sheet";
import { parseGs2Link, GS2_LINK_REFUSAL } from "../../lib/gs2Link";

type Cam = "starting" | "live" | "denied" | "none" | "error";
const CAM_TEXT: Record<Exclude<Cam, "starting" | "live">, string> = {
  denied: "Camera access is off for GS2. Allow the camera in your browser or phone settings to scan, or enter the code below.",
  none: "No camera was found on this device. Enter the code or paste the link below.",
  error: "The camera could not be started. Enter the code or paste the link below.",
};

export default function QrScanner({ onClose }: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [cam, setCam] = useState<Cam>("starting");
  const [refusal, setRefusal] = useState("");
  const [manual, setManual] = useState("");
  const [manualErr, setManualErr] = useState("");
  const done = useRef(false);

  // Navigate FIRST, then close. Closing a sheet consumes its own Back entry (overlay9: history.back(), which lands a
  // moment later) unless the close has already navigated; setting the address after the close raced that Back, which
  // then undid the navigation and left the golfer on Home.
  const open = (hash: string) => { done.current = true; location.hash = hash; onClose(); };

  useEffect(() => {
    let stream: MediaStream | null = null, raf = 0, stop = false, lastBad = "";
    const release = () => { stop = true; cancelAnimationFrame(raf); try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* */ } };
    (async () => {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") { setCam("none"); return; }
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false }); }
      catch (e: any) { setCam(e && (e.name === "NotAllowedError" || e.name === "SecurityError") ? "denied" : e && (e.name === "NotFoundError" || e.name === "OverconstrainedError") ? "none" : "error"); return; }
      if (stop) { release(); return; }
      const v = video.current; if (!v) { release(); return; }
      v.srcObject = stream; v.setAttribute("playsinline", "true"); v.muted = true;
      try { await v.play(); } catch { /* autoplay refused: frames still arrive once the golfer taps */ }
      let jsQR: any; try { jsQR = (await import("jsqr")).default; } catch { setCam("error"); release(); return; }
      if (stop) return;
      setCam("live");
      const canvas = document.createElement("canvas"); const g = canvas.getContext("2d", { willReadFrequently: true })!;
      let last = 0;
      const tick = (t: number) => {
        if (stop || done.current) return;
        raf = requestAnimationFrame(tick);
        if (t - last < 140 || v.readyState < 2 || !v.videoWidth) return;          // about seven decodes a second
        last = t;
        const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
        canvas.width = Math.round(v.videoWidth * scale); canvas.height = Math.round(v.videoHeight * scale);
        g.drawImage(v, 0, 0, canvas.width, canvas.height);
        let hit: any = null; try { hit = jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" }); } catch { hit = null; }
        if (!hit || !hit.data) return;
        const res = parseGs2Link(hit.data, location.origin);
        if (res.ok) { release(); open(res.hash); }
        else if (hit.data !== lastBad) { lastBad = hit.data; setRefusal(GS2_LINK_REFUSAL[res.reason === "empty" ? "not-gs2" : res.reason]); }
      };
      raf = requestAnimationFrame(tick);
    })();
    return release;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = () => {
    const res = parseGs2Link(manual, location.origin);
    if (res.ok) open(res.hash); else setManualErr(GS2_LINK_REFUSAL[res.reason]);
  };

  return (
    <Sheet title="Scan a GS2 code" onClose={onClose} className="sheet qrx-sheet" testId="qr-scanner">
      <div className={`qrx-view qrx-${cam}`} data-testid="qrx-view" data-cam={cam}>
        <video ref={video} className="qrx-video" playsInline muted aria-label="Camera preview" />
        {cam === "live" && <span className="qrx-frame" aria-hidden="true" />}
        {cam === "starting" && <div className="qrx-msg"><Camera size={26} aria-hidden="true" /><p>Starting the camera…</p></div>}
        {cam !== "live" && cam !== "starting" && <div className="qrx-msg" role="status" data-testid="qrx-camstate"><CameraOff size={26} aria-hidden="true" /><p>{CAM_TEXT[cam]}</p></div>}
      </div>
      {cam === "live" && <p className="qrx-hint">Point the camera at the QR code from your organizer.</p>}
      <p className="qrx-refusal" role="alert" data-testid="qrx-refusal">{refusal}</p>
      <label className="qrx-manual">
        <span>Or enter the code / paste the link</span>
        <div className="qrx-row">
          <input className="code-in qrx-in" value={manual} onChange={(e) => { setManual(e.target.value); setManualErr(""); }} onKeyDown={(e) => { if (e.key === "Enter") submit(); }} placeholder="ABCD or a GS2 link" autoCapitalize="characters" autoCorrect="off" spellCheck={false} data-testid="qrx-manual" />
          <button type="button" className="primary qrx-go" onClick={submit} aria-label="Open" data-testid="qrx-go"><ChevronRight size={20} aria-hidden="true" /></button>
        </div>
      </label>
      <p className="qrx-manual-err" role="alert" data-testid="qrx-manual-err">{manualErr}</p>
    </Sheet>
  );
}
