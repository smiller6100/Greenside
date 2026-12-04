"""Overlapping-tile iterator over a georeferenced raster.

Segmentation models want fixed 512x512 tiles; a course raster is larger, so we slide a window with
overlap and carry each tile's affine transform so predictions can be placed back on the ground. The
overlap plus downstream cross-tile dedup is what keeps a green split by a seam from becoming two greens.
"""
from __future__ import annotations
from dataclasses import dataclass
import numpy as np
import rasterio
from rasterio.windows import Window
from rasterio.transform import Affine


@dataclass
class Tile:
    array: np.ndarray      # (bands, H, W) uint8
    transform: Affine      # maps this tile's pixel (col,row) -> projected CRS
    col_off: int
    row_off: int


def iter_tiles(path: str, size: int = 512, overlap: int = 64):
    """Yield overlapping Tiles covering the whole raster (edge tiles are padded to `size`)."""
    step = size - overlap
    with rasterio.open(path) as src:
        W, H, C = src.width, src.height, src.count
        for row_off in range(0, max(H - overlap, 1), step):
            for col_off in range(0, max(W - overlap, 1), step):
                w = min(size, W - col_off)
                h = min(size, H - row_off)
                win = Window(col_off, row_off, w, h)
                arr = src.read(window=win)  # (C, h, w)
                if h < size or w < size:    # pad to a square tile; padding is ignored on readback
                    padded = np.zeros((C, size, size), dtype=arr.dtype)
                    padded[:, :h, :w] = arr
                    arr = padded
                yield Tile(array=arr, transform=src.window_transform(win), col_off=col_off, row_off=row_off)
