"""A TV whose remote link never names the app in front: the bridge reads it over ADB instead."""
import asyncio
import os
import sys
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "bridge"))

import tv  # noqa: E402

TOP = "  topResumedActivity=ActivityRecord{1 u0 com.google.android.youtube.tv/.MainActivity t9}"


def make(current_app=None, on=True):
    d = tv.TV({"id": "t", "name": "T", "host": "tv.example.org", "paired": True})
    d.remote = MagicMock(current_app=current_app, is_on=on)
    d.connected = True
    d.adb_ok = True
    return d


async def one_round(d):
    """Run _watch_front through one 5 s turn without waiting 5 s."""
    real_sleep = asyncio.sleep
    calls = {"n": 0}

    async def fast_sleep(_s):
        calls["n"] += 1
        if calls["n"] > 1:
            raise asyncio.CancelledError
        await real_sleep(0)

    with patch.object(tv.asyncio, "sleep", fast_sleep):
        try:
            await d._watch_front()
        except asyncio.CancelledError:
            pass


class FrontFallbackTests(unittest.IsolatedAsyncioTestCase):
    async def test_silent_remote_reads_front_over_adb(self):
        d = make()
        d.adb = AsyncMock(return_value=TOP)
        await one_round(d)
        self.assertEqual(d.current_package, "com.google.android.youtube.tv")

    async def test_remote_that_names_the_app_wins_and_skips_adb(self):
        d = make(current_app="com.netflix.ninja")
        d.adb = AsyncMock(return_value=TOP)
        await one_round(d)
        d.adb.assert_not_called()
        self.assertEqual(d.current_package, "com.netflix.ninja")

    async def test_standby_clears_the_fallback(self):
        d = make(on=False)
        d._adb_front = "com.google.android.youtube.tv"
        d.adb = AsyncMock(return_value=TOP)
        await one_round(d)
        d.adb.assert_not_called()
        self.assertIsNone(d._adb_front)


if __name__ == "__main__":
    unittest.main()
