import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import renew_devmode


class TokenTest(unittest.TestCase):
    def test_token(self):
        self.assertTrue(renew_devmode.valid_token("a1" * 32))
        self.assertFalse(renew_devmode.valid_token(""))
        self.assertFalse(renew_devmode.valid_token("cat: No such file or directory"))
        self.assertFalse(renew_devmode.valid_token("a1" * 32 + "&x=1"))


if __name__ == "__main__":
    unittest.main()
