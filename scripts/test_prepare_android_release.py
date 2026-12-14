import unittest

from prepare_android_release import calculate_next_version, sha256_bytes


class ReleaseVersionTests(unittest.TestCase):
    def test_first_release_after_current_baseline(self):
        self.assertEqual(calculate_next_version("1.9.256", 342, "v1.9.256"), ("1.9.257", 343))

    def test_advances_from_latest_release_not_static_baseline(self):
        self.assertEqual(calculate_next_version("1.9.256", 342, "v1.9.259"), ("1.9.260", 346))

    def test_asset_sha256_uses_utf8_content(self):
        self.assertEqual(
            sha256_bytes(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        )

    def test_rejects_major_minor_drift(self):
        with self.assertRaises(ValueError):
            calculate_next_version("1.9.256", 342, "v1.10.0")

    def test_rejects_malformed_tag(self):
        with self.assertRaises(ValueError):
            calculate_next_version("1.9.256", 342, "release-1.9.257")


if __name__ == "__main__":
    unittest.main()
