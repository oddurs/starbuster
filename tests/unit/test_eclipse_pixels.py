"""The missing light must be traced to the star that eclipses, with a neighbour in the same image."""

from __future__ import annotations

import unittest

import numpy as np

from scripts import eclipse_pixels as pixels

_TARGET, _NEIGHBOUR = (5.1, 4.9, 11.0), (7.0, 5.6, 12.0)
_MIDDLE, _WIDTH = 2459000.0, 0.5


def _images(eclipsing: tuple[float, float, float]) -> tuple[np.ndarray, np.ndarray]:
    """Both stars, a drifting background, and a 10% dip in one of the stars."""
    rng = np.random.default_rng(2)
    times = _MIDDLE + np.arange(-2, 2, 1 / 48)
    y, x = np.mgrid[:11, :11]
    images = rng.normal(0, 1.0, (len(times), 11, 11)) + 5 * (times - _MIDDLE)[:, None, None]
    for star in (_TARGET, _NEIGHBOUR):
        light = 4000 * 10 ** (-0.4 * (star[2] - 11.0)) * np.exp(-((x - star[0]) ** 2 + (y - star[1]) ** 2) / 1.125)
        dip = (np.abs(times - _MIDDLE) < _WIDTH / 2) * (0.1 if star is eclipsing else 0.0)
        images += light * (1 - dip)[:, None, None]
    return times, images


class EclipsePixelsTest(unittest.TestCase):
    def _verdict(self, eclipsing: tuple[float, float, float]) -> str:
        image, error = pixels.missing_light(*_images(eclipsing), _MIDDLE, _WIDTH)
        column, row, _ = pixels.star_position(image, error, _TARGET[:2])
        return str(pixels.verdict((column, row), [_TARGET, _NEIGHBOUR], 0.05)["verdict"])

    def test_an_eclipse_of_the_target_is_found_on_the_target(self) -> None:
        self.assertEqual(self._verdict(_TARGET), "target")

    def test_an_eclipse_of_the_neighbour_is_found_on_the_neighbour(self) -> None:
        self.assertEqual(self._verdict(_NEIGHBOUR), "neighbour")

    def test_a_star_too_faint_to_make_the_dip_is_no_rival(self) -> None:
        faint = (5.3, 5.0, 16.0)
        self.assertEqual(pixels.verdict((5.2, 4.95), [_TARGET, faint], 0.05)["verdict"], "target")

    def test_an_equal_star_in_the_same_pixel_stays_a_rival(self) -> None:
        twin = (5.3, 5.0, 11.5)
        self.assertEqual(pixels.verdict((5.2, 4.95), [_TARGET, twin], 0.05)["verdict"], "target or close neighbour")


if __name__ == "__main__":
    unittest.main()
