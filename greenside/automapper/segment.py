"""Pluggable segmentation interface.

The harness is deliberately model-INDEPENDENT (per the review): everything downstream consumes a
per-class probability map, so any model can slot in behind `Segmenter.predict`. Two implementations:

  * SyntheticSegmenter — turns the planted-green signature into a probability map so the pipeline can be
    developed and evaluated with no model weights and no imagery rights. It is NOT a real detector.
  * AriadSegmenter — the real ariadgolf/golf-course-segmentation wiring (U-Net/ResNet-34, 4-band NAIP,
    512px @ 0.6 m, class 1 = green), encoded exactly per the model card BUT HARD-GATED: it refuses to run
    unless `license_ok=True` is passed, because the published weights carry no usage grant. Do not set
    that flag until written permission from Ariad is on file.
"""
from __future__ import annotations
from typing import Protocol
import numpy as np

GREEN_CLASS = 1  # class index for "green" in the 6-class scheme (bg, green, tee, fairway, bunker, water)


class Segmenter(Protocol):
    n_classes: int
    def predict(self, tile_rgbn: np.ndarray) -> np.ndarray:
        """tile_rgbn: (4, H, W) uint8 (R,G,B,NIR). Returns (n_classes, H, W) float32 probabilities."""
        ...


class SyntheticSegmenter:
    """Rule on the planted signature -> a soft green probability. Stand-in for a trained model."""
    n_classes = 6

    def predict(self, tile_rgbn: np.ndarray) -> np.ndarray:
        r, g, b, n = [tile_rgbn[i].astype(np.float32) for i in range(4)]
        # High green, suppressed red/blue, moderate NIR -> putting-green-like. Smooth to a 0..1 prob.
        score = (g - r).clip(0) + (g - b).clip(0) - (np.abs(n - 150))
        green = 1.0 / (1.0 + np.exp(-(score - 60.0) / 25.0))  # logistic with a margin above background
        probs = np.zeros((self.n_classes, *green.shape), dtype=np.float32)
        probs[GREEN_CLASS] = green
        probs[0] = 1.0 - green  # background takes the remainder
        return probs


# ----- Real model wiring, gated on licensing (do NOT enable until permission is granted) -----
# Per the model card: bands R,G,B,NIR; 512x512 uint8 @ 0.6 m/px; normalize (x-mean)/std with these,
# NOT /255 and NOT ImageNet stats.
ARIAD_MEAN = np.array([108.314, 118.389, 97.68, 158.925], dtype=np.float32)
ARIAD_STD = np.array([42.693, 38.205, 33.022, 51.632], dtype=np.float32)


class AriadSegmenter:
    def __init__(self, weights_dir: str, license_ok: bool = False):
        if not license_ok:
            raise PermissionError(
                "ariadgolf weights carry no usage grant in their model card. Refusing to run. "
                "Obtain written permission from Ariad, then construct with license_ok=True.")
        import torch  # noqa: F401
        import segmentation_models_pytorch as smp
        self.n_classes = 6
        self._torch = __import__("torch")
        self.model = smp.from_pretrained(weights_dir).eval()

    def predict(self, tile_rgbn: np.ndarray) -> np.ndarray:
        torch = self._torch
        x = tile_rgbn.astype(np.float32)
        x = (x - ARIAD_MEAN[:, None, None]) / ARIAD_STD[:, None, None]
        with torch.no_grad():
            logits = self.model(torch.from_numpy(x[None]))
            probs = torch.softmax(logits, dim=1)[0].cpu().numpy()
        return probs
