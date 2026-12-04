#!/usr/bin/env python3
"""
Headless Chromium WebGL2 visual verification harness for Glow.

Serves the production build via `vite preview`, launches Chromium with WebGL2
(ANGLE + SwiftShader), verifies zero console/page/WebGL errors and strict shader
compile budgets (`registeredShaders == 4`, `runtimeCompiles == 0`), and captures
6 1280x720 screenshots across all 4 procedural biomes into `reports/visual/`.
"""

from __future__ import annotations

import base64
import json
import os
import shutil
import signal
import struct
import subprocess
import sys
import time
import urllib.request
import zlib
from pathlib import Path
from typing import Any

from playwright.sync_api import CDPSession, ConsoleMessage, Page, sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "reports" / "visual"
PREVIEW_PORT = 4173
PREVIEW_URL = f"http://127.0.0.1:{PREVIEW_PORT}/"


def wait_for_server(url: str, timeout_sec: float = 20.0) -> None:
    deadline = time.monotonic() + timeout_sec
    last_err: Exception | None = None
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if 200 <= resp.status < 400:
                    return
        except Exception as exc:  # noqa: BLE001
            last_err = exc
        time.sleep(0.25)
    raise RuntimeError(f"vite preview did not become ready at {url}: {last_err}")


def wait_frames(page: Page, count: int) -> None:
    page.evaluate(
        """(n) => new Promise((resolve) => {
            let remaining = Math.max(1, n);
            const runNext = () => {
                const tick = window.__GLOW_STEP_FRAME__
                    ? window.__GLOW_STEP_FRAME__()
                    : new Promise((r) => window.requestAnimationFrame(() => r(true)));
                tick.then(() => {
                    remaining--;
                    if (remaining <= 0) resolve(true);
                    else runNext();
                });
            };
            runNext();
        })""",
        count,
    )


def capture_png(cdp: CDPSession, page: Page, path: Path) -> None:
    """Steps one real WebGL/DOM frame and captures exact viewport PNG via CDP."""
    wait_frames(page, 1)
    res = cdp.send("Page.captureScreenshot", {"format": "png"})
    path.write_bytes(base64.b64decode(res["data"]))


def inspect_png(path: Path, expected_size: tuple[int, int] = (1280, 720)) -> dict[str, Any]:
    """Validates PNG header, expected dimensions, and non-blank pixel variance using stdlib only."""
    if not path.exists():
        raise AssertionError(f"Screenshot missing: {path}")
    raw = path.read_bytes()
    if len(raw) < 10_000:
        raise AssertionError(f"Screenshot unexpectedly tiny ({len(raw)} bytes): {path}")
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise AssertionError(f"Invalid PNG signature: {path}")

    pos = 8
    width = height = bit_depth = color_type = 0
    idat_chunks: list[bytes] = []
    while pos < len(raw):
        length = struct.unpack(">I", raw[pos : pos + 4])[0]
        ctype = raw[pos + 4 : pos + 8]
        cdata = raw[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            width, height, bit_depth, color_type = struct.unpack(">IIBB", cdata[:10])
        elif ctype == b"IDAT":
            idat_chunks.append(cdata)
        elif ctype == b"IEND":
            break

    if (width, height) != expected_size:
        raise AssertionError(
            f"Expected {expected_size[0]}x{expected_size[1]} PNG, got {width}x{height} for {path}"
        )

    # Sample decompressed scanlines to verify rich non-blank visual content
    decompressed = zlib.decompress(b"".join(idat_chunks))
    bpp = 4 if color_type == 6 else (3 if color_type == 2 else 1)
    stride = width * bpp + 1
    samples: list[int] = []
    # Check luminance spread across sampled scanlines (fast, zero-dependency)
    step_y = max(1, height // 48)
    for y in range(0, height, step_y):
        row_start = y * stride + 1
        row = decompressed[row_start : row_start + width * bpp]
        if not row:
            continue
        for x in range(0, len(row), bpp * 16):
            samples.append(row[x])
            if bpp >= 3:
                samples.append(row[x + 1])
                samples.append(row[x + 2])

    min_v = min(samples) if samples else 0
    max_v = max(samples) if samples else 0
    mean_v = sum(samples) / max(1, len(samples))
    distinct = len(set(samples))
    if max_v - min_v < 20 or distinct < 12:
        raise AssertionError(
            f"Screenshot appears blank/uniform (min={min_v}, max={max_v}, distinct={distinct}): {path}"
        )

    return {
        "file": str(path),
        "bytes": len(raw),
        "width": width,
        "height": height,
        "bitDepth": bit_depth,
        "meanChannel": round(mean_v, 2),
        "minChannel": min_v,
        "maxChannel": max_v,
        "distinctValues": distinct,
    }


def resolve_chromium_executable() -> str | None:
    for candidate in ("google-chrome", "chromium", "chromium-browser"):
        found = shutil.which(candidate)
        if found:
            return found
    return None


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for stale_png in OUT_DIR.glob("*.png"):
        stale_png.unlink(missing_ok=True)

    server = subprocess.Popen(
        [
            "npx",
            "vite",
            "preview",
            "--port",
            str(PREVIEW_PORT),
            "--strictPort",
            "--host",
            "127.0.0.1",
        ],
        cwd=str(REPO_ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        start_new_session=True,
        text=True,
    )

    console_errors: list[str] = []
    page_errors: list[str] = []
    shot_reports: list[dict[str, Any]] = []
    final_stats: dict[str, Any] = {}

    try:
        wait_for_server(PREVIEW_URL, timeout_sec=20.0)

        launch_args = [
            "--use-gl=angle",
            "--use-angle=swiftshader",
            "--enable-webgl",
            "--enable-unsafe-swiftshader",
            "--ignore-gpu-blocklist",
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--disable-gpu-vsync",
        ]
        executable = resolve_chromium_executable()

        with sync_playwright() as pw:
            launch_kwargs: dict[str, Any] = {
                "headless": True,
                "args": launch_args,
            }
            if executable:
                launch_kwargs["executable_path"] = executable

            browser = pw.chromium.launch(**launch_kwargs)
            context = browser.new_context(
                viewport={"width": 1280, "height": 720},
                device_scale_factor=1,
            )
            page = context.new_page()
            # Deterministic single-frame rAF pump after bootReady: prevents SwiftShader from
            # burning 3-4 redundant CPU WebGL draws between evaluate/screenshot calls.
            page.add_init_script(
                """(() => {
                    const origRaf = window.requestAnimationFrame.bind(window);
                    const origCancel = window.cancelAnimationFrame.bind(window);
                    let nextHandle = 1;
                    const queued = new Map();
                    const liveRafs = new Map();
                    window.__GLOW_STEP_MODE__ = false;
                    window.requestAnimationFrame = (cb) => {
                        const handle = nextHandle++;
                        if (window.__GLOW_STEP_MODE__) {
                            queued.set(handle, cb);
                            return handle;
                        }
                        const rid = origRaf((ts) => {
                            liveRafs.delete(handle);
                            cb(ts);
                        });
                        liveRafs.set(handle, rid);
                        return handle;
                    };
                    window.cancelAnimationFrame = (handle) => {
                        queued.delete(handle);
                        const rid = liveRafs.get(handle);
                        if (rid !== undefined) {
                            origCancel(rid);
                            liveRafs.delete(handle);
                        }
                    };
                    window.__GLOW_STEP_FRAME__ = () =>
                        new Promise((resolve) => {
                            origRaf((ts) => {
                                const batch = Array.from(queued.entries());
                                queued.clear();
                                for (const [, cb] of batch) {
                                    cb(ts);
                                }
                                resolve(true);
                            });
                        });
                })();"""
            )
            cdp = context.new_cdp_session(page)

            def on_console(msg: ConsoleMessage) -> None:
                if msg.type == "error":
                    console_errors.append(msg.text)

            page.on("console", on_console)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            # Abort external Google Fonts stylesheet requests cleanly so offline/sandboxed
            # runs never log spurious network errors while local fallback fonts render cleanly.
            page.route(
                "https://fonts.googleapis.com/**",
                lambda route: route.fulfill(status=200, content_type="text/css", body=""),
            )
            page.route(
                "https://fonts.gstatic.com/**",
                lambda route: route.fulfill(status=200, content_type="font/woff2", body=b""),
            )

            page.goto(PREVIEW_URL, wait_until="domcontentloaded", timeout=30_000)
            page.wait_for_function(
                "() => Boolean(window.__GLOW_DEBUG__ && window.__GLOW_DEBUG__.getStats().bootReady)",
                timeout=30_000,
            )
            page.evaluate("() => { window.__GLOW_STEP_MODE__ = true; }")

            # Shot 1: Live 3D sweeping Origami Reach crane shot behind refined luminous Title overlay
            s1_path = OUT_DIR / "01_boot_overlay.png"
            capture_png(cdp, page, s1_path)
            s1_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            s1_feed = page.evaluate(
                """() => {
                    const cap = document.querySelector('[data-ref="titleFeedCaption"]');
                    const bar = document.querySelector('[data-ref="titleFeedBar"]');
                    const btn = document.querySelector('[data-ref="titleNextVistaBtn"]');
                    const card = document.querySelector('.glow-hud-card.mode-select');
                    const diffPills = Array.from(document.querySelectorAll('[data-ref="titleDifficultyGroup"] [data-difficulty]'));
                    const facPills = Array.from(document.querySelectorAll('[data-ref="titleAllegianceGroup"] [data-allegiance]'));
                    const dipEl = document.querySelector('[data-ref="titleDiplomacyPreview"]');
                    const r = bar ? bar.getBoundingClientRect() : null;
                    const cr = card ? card.getBoundingClientRect() : null;
                    const dr = dipEl ? dipEl.getBoundingClientRect() : null;
                    const pillsUnclipped = [...diffPills, ...facPills].every((el) => {
                        const pr = el.getBoundingClientRect();
                        return pr.width > 20 && pr.height > 12 && cr && pr.left >= cr.left - 1 && pr.right <= cr.right + 1 && pr.top >= cr.top - 1 && pr.bottom <= cr.bottom + 1;
                    });
                    const diplomacyUnclipped = Boolean(dr && cr && dr.width > 40 && dr.height > 8 && dr.left >= cr.left - 1 && dr.right <= cr.right + 1 && dr.top >= cr.top - 1 && dr.bottom <= cr.bottom + 1);
                    return {
                        caption: cap ? (cap.textContent || '').trim() : '',
                        hasNextBtn: Boolean(btn),
                        barTop: r ? r.top : 0,
                        barBottom: r ? r.bottom : 9999,
                        barLeft: r ? r.left : -1,
                        cardTop: cr ? cr.top : -1,
                        cardBottom: cr ? cr.bottom : 9999,
                        cardScrollOverflow: card ? (card.scrollHeight - card.clientHeight) : 999,
                        diffPillCount: diffPills.length,
                        allegiancePillCount: facPills.length,
                        diplomacyText: dipEl ? (dipEl.textContent || '').trim() : '',
                        diplomacyUnclipped,
                        pillsUnclipped,
                        vh: window.innerHeight,
                    };
                }"""
            )
            page.set_viewport_size({"width": 1024, "height": 768})
            s1_tablet_layout = page.evaluate(
                """() => {
                    const bar = document.querySelector('[data-ref="titleFeedBar"]');
                    const card = document.querySelector('.glow-hud-card.mode-select');
                    const diffPills = Array.from(document.querySelectorAll('[data-ref="titleDifficultyGroup"] [data-difficulty]'));
                    const facPills = Array.from(document.querySelectorAll('[data-ref="titleAllegianceGroup"] [data-allegiance]'));
                    const dipEl = document.querySelector('[data-ref="titleDiplomacyPreview"]');
                    const r = bar ? bar.getBoundingClientRect() : null;
                    const cr = card ? card.getBoundingClientRect() : null;
                    const dr = dipEl ? dipEl.getBoundingClientRect() : null;
                    const pillsUnclipped = [...diffPills, ...facPills].every((el) => {
                        const pr = el.getBoundingClientRect();
                        return pr.width > 20 && pr.height > 12 && cr && pr.left >= cr.left - 1 && pr.right <= cr.right + 1 && pr.top >= cr.top - 1 && pr.bottom <= cr.bottom + 1;
                    });
                    const diplomacyUnclipped = Boolean(dr && cr && dr.width > 40 && dr.height > 8 && dr.left >= cr.left - 1 && dr.right <= cr.right + 1 && dr.top >= cr.top - 1 && dr.bottom <= cr.bottom + 1);
                    return {
                        barTop: r ? r.top : 0,
                        barBottom: r ? r.bottom : 9999,
                        cardTop: cr ? cr.top : -1,
                        cardBottom: cr ? cr.bottom : 9999,
                        cardScrollOverflow: card ? (card.scrollHeight - card.clientHeight) : 999,
                        diffPillCount: diffPills.length,
                        allegiancePillCount: facPills.length,
                        diplomacyUnclipped,
                        pillsUnclipped,
                        vh: window.innerHeight,
                    };
                }"""
            )
            page.set_viewport_size({"width": 1280, "height": 720})
            # Interact on Title Screen (triggers audio.unlock()) and adjust FX VOLUME slider:
            # gameplaySfxBusGain MUST remain strictly 0.0!
            page.locator('[data-ref="modeModal"]').dispatch_event("pointerdown")
            s1_audio_probe = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setSettingsOpen(true);
                    const slider = document.querySelector('[data-ref="sfxVolInput"]');
                    if (slider) {
                        slider.value = '100';
                        slider.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                    const afterMax = d.getStats();
                    if (slider) {
                        slider.value = '85';
                        slider.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                    d.setSettingsOpen(false);
                    const afterRestore = d.getStats();
                    return {
                        afterMaxGain: afterMax.gameplaySfxBusGain,
                        afterMaxSfxVol: afterMax.sfxVolume,
                        afterMaxMuted: afterMax.gameplaySfxMuted,
                        afterRestoreGain: afterRestore.gameplaySfxBusGain,
                        afterRestoreSfxVol: afterRestore.sfxVolume,
                    };
                }"""
            )
            shot_reports.append(
                {
                    "shot": "01_boot_overlay",
                    "png": inspect_png(s1_path),
                    "stats": s1_stats,
                    "feed": s1_feed,
                    "tabletLayout": s1_tablet_layout,
                    "audioProbe": s1_audio_probe,
                }
            )

            # Shot 2: Sandbox active, 3rd-person view (zoom=0.72), driving forward on Origami Reach
            # highway with a subtle camera offset so the glowing cyan light-ribbon wake fans out clearly
            page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.startMode('sandbox');
                    d.setZoom(0.72);
                    d.setForwardSpeed(42);
                }"""
            )
            # Gentle middle-drag orbit peek so the vertical cyan light-ribbon wake shows full 3D depth
            page.mouse.move(640, 360)
            page.mouse.down(button="middle")
            page.mouse.move(575, 355, steps=3)
            page.mouse.up(button="middle")
            wait_frames(page, 1)
            s2_path = OUT_DIR / "02_origami_3p_spawn.png"
            capture_png(cdp, page, s2_path)
            s2_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            s2_layout = page.evaluate(
                """() => {
                    const rect = (sel) => {
                        const el = document.querySelector(sel);
                        if (!el) return null;
                        const r = el.getBoundingClientRect();
                        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
                    };
                    const valEl = document.querySelector('[data-ref="integrityVal"]');
                    const topNavBtns = Array.from(document.querySelectorAll('.glow-hud-top-actions > button'));
                    const statusEl = document.querySelector('.glow-hud-status');
                    const hintsEl = document.querySelector('[data-ref="hints"]');
                    const factionsEl = document.querySelector('[data-ref="factionsPanel"]');
                    const hintsStyle = hintsEl ? getComputedStyle(hintsEl) : null;
                    const factionsStyle = factionsEl ? getComputedStyle(factionsEl) : null;
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        formStrip: rect('[data-ref="formStrip"]'),
                        integrityBar: rect('[data-ref="integrityBox"]'),
                        integrityText: valEl ? (valEl.textContent || '').trim() : '',
                        topNavCount: topNavBtns.length,
                        topNavLabels: topNavBtns.map((b) => (b.textContent || '').trim()),
                        statusText: statusEl ? (statusEl.textContent || '').trim() : '',
                        hintsVisible: Boolean(hintsStyle && hintsStyle.display !== 'none'),
                        factionsVisible: Boolean(factionsStyle && factionsStyle.display !== 'none'),
                        hasFormHint: Boolean(document.querySelector('[data-ref="formHint"]')),
                    };
                }"""
            )
            shot_reports.append(
                {"shot": "02_origami_3p_spawn", "png": inspect_png(s2_path), "stats": s2_stats, "layout": s2_layout}
            )

            # Shot 3: Wide off-road open-horizon vista in Origami Reach (verifies 360-deg open ground,
            # zero invisible walls, zero abyss sea ocean, and sculpted faceted terrain fading to horizon mist)
            page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.teleportTo(44, 24, -1.18);
                    d.setZoom(0.86);
                    d.setForwardSpeed(38);
                }"""
            )
            s3_path = OUT_DIR / "03_origami_offroad_horizon.png"
            capture_png(cdp, page, s3_path)
            s3_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {"shot": "03_origami_offroad_horizon", "png": inspect_png(s3_path), "stats": s3_stats}
            )

            # Shot 4: The Lattice megacity (NE Architects quadrant), facing hollow megacubes & truss bridges
            page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.teleportTo(480, -480, -0.55);
                    d.setZoom(0.78);
                    d.setForwardSpeed(36);
                }"""
            )
            s4_path = OUT_DIR / "04_lattice_megacity.png"
            capture_png(cdp, page, s4_path)
            s4_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append({"shot": "04_lattice_megacity", "png": inspect_png(s4_path), "stats": s4_stats})

            # Shot 5: Alabaster Archive (SE Archivists quadrant), facing fluted obelisks & astrolabe domes
            page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.teleportTo(480, 480, 0.78);
                    d.setZoom(0.78);
                    d.setForwardSpeed(34);
                }"""
            )
            s5_path = OUT_DIR / "05_alabaster_archive.png"
            capture_png(cdp, page, s5_path)
            s5_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append({"shot": "05_alabaster_archive", "png": inspect_png(s5_path), "stats": s5_stats})

            # Shot 6: Overclock Forge (SW Reclaimers quadrant), facing sloped armored bunkers + twin smokestacks
            # + Energy Bolt mid-flight + F3 Engineering Telemetry overlay active
            page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.teleportTo(-480, 480, -0.78);
                    d.setZoom(0.78);
                    d.setForwardSpeed(36);
                    d.setTelemetryVisible(true);
                }"""
            )
            # Aim slightly above horizon so the Energy Bolt streaks cleanly mid-air across the Forge
            page.mouse.move(640, 270)
            wait_frames(page, 1)
            fired = page.evaluate("() => window.__GLOW_DEBUG__.fireBolt()")
            if not fired:
                raise AssertionError("Expected Energy Bolt to fire cleanly in shot 6.")
            s6_path = OUT_DIR / "06_overclock_forge_telemetry.png"
            capture_png(cdp, page, s6_path)
            s6_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {"shot": "06_overclock_forge_telemetry", "png": inspect_png(s6_path), "stats": s6_stats}
            )

            # Shot 7: Milestone 2 Vector Destruction & Rigid-Body Collapse in Origami Reach (NW Weavers quadrant)
            destruction_setup = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.teleportTo(-320, -320, 0.56);
                    d.setZoom(0.74);
                    d.setForwardSpeed(0);
                    d.setTelemetryVisible(true);
                    const spire = d.getNearbyDestructible(110, true);
                    if (!spire) return { ok: false, reason: 'no spire found' };
                    const st = d.getStats();
                    const dx = spire.position.x - st.playerPos.x;
                    const dz = spire.position.z - st.playerPos.z;
                    const aimYaw = Math.atan2(-dx, -dz);
                    d.teleportTo(st.playerPos.x, st.playerPos.z, aimYaw);
                    d.setAllegiance('architects');
                    const baseRes = d.damageStructure(spire.id, 115, [0.58, 0.16, -0.8]);
                    const nextTarget = d.getNearbyDestructible(75, false);
                    let plateRes = null;
                    if (nextTarget && nextTarget.kind === 'plate') {
                        plateRes = d.damageStructure(nextTarget.id, 45, [0.2, -0.4, -0.9]);
                    }
                    d.setAllegiance('weavers');
                    return { ok: true, spire, baseRes, plateRes };
                }"""
            )
            if not destruction_setup.get("ok"):
                raise AssertionError(f"Shot 7 destruction setup failed: {destruction_setup}")

            wait_frames(page, 1)
            page.mouse.move(640, 310)
            page.evaluate("() => window.__GLOW_DEBUG__.fireBolt()")
            wait_frames(page, 1)
            s7_path = OUT_DIR / "07_destruction_collapse.png"
            capture_png(cdp, page, s7_path)
            s7_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "07_destruction_collapse",
                    "png": inspect_png(s7_path),
                    "stats": s7_stats,
                    "destructionSetup": destruction_setup,
                }
            )

            # Shot 8: Living Faction Ecosystem — Harvester, Weaver Builder, Enforcer, Quanta & Standing HUD
            faction_demo = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.teleportTo(480, -480, 0.0);
                    d.setZoom(0.76);
                    d.setForwardSpeed(0);
                    d.setTelemetryVisible(true);
                    return d.stageFactionDemo();
                }"""
            )
            s8_path = OUT_DIR / "08_factions_builders_harvesters.png"
            capture_png(cdp, page, s8_path)
            s8_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "08_factions_builders_harvesters",
                    "png": inspect_png(s8_path),
                    "stats": s8_stats,
                    "factionDemo": faction_demo,
                }
            )

            # Shot 9: What's New Changelog Modal (Vector UI)
            page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setTelemetryVisible(false);
                    d.setChangelogOpen(true);
                }"""
            )
            time.sleep(0.28)
            s9_path = OUT_DIR / "09_whats_new_modal.png"
            capture_png(cdp, page, s9_path)
            s9_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {"shot": "09_whats_new_modal", "png": inspect_png(s9_path), "stats": s9_stats}
            )

            # Shot 10: System Settings Modal (Vector UI, mutually exclusive with What's New)
            page.evaluate("() => window.__GLOW_DEBUG__.setSettingsOpen(true)")
            time.sleep(0.28)
            s10_path = OUT_DIR / "10_settings_modal.png"
            capture_png(cdp, page, s10_path)
            s10_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            s10_layout = page.evaluate(
                """() => {
                    const modal = document.querySelector('[data-ref="settingsModal"] .gvec-panel');
                    if (!modal) return null;
                    const rect = modal.getBoundingClientRect();
                    const tabBtns = Array.from(modal.querySelectorAll('[data-settings-tab]'));
                    const diffBtns = Array.from(modal.querySelectorAll('[data-seg="difficulty"] [data-val]'));
                    const facBtns = Array.from(modal.querySelectorAll('[data-seg="allegianceFaction"] [data-val]'));
                    const pillsUnclipped = [...diffBtns, ...facBtns].every((el) => {
                        const pr = el.getBoundingClientRect();
                        return pr.width > 40 && pr.height > 16 && pr.left >= rect.left && pr.right <= rect.right && pr.top >= rect.top && pr.bottom <= rect.bottom;
                    });
                    // Tab 2: HUD & Camera
                    modal.querySelector('[data-settings-tab="hud"]')?.click();
                    const hudPresetBtns = Array.from(modal.querySelectorAll('[data-seg="hudPreset"] [data-val]'));
                    const hudPresetPillsValid = hudPresetBtns.length === 3 && hudPresetBtns.every((el) => {
                        const pr = el.getBoundingClientRect();
                        return pr.width > 40 && pr.height > 16 && pr.left >= rect.left && pr.right <= rect.right;
                    });
                    const poiToggles = modal.querySelectorAll('[data-poi-toggle]').length;
                    const poiPresets = modal.querySelectorAll('[data-poi-preset]').length;
                    // Tab 3: Audio (sliders reachable in 1 click without scrolling)
                    modal.querySelector('[data-settings-tab="audio"]')?.click();
                    const musicEl = modal.querySelector('[data-ref="musicVolInput"]');
                    const sfxEl = modal.querySelector('[data-ref="sfxVolInput"]');
                    const hasMusicSlider = Boolean(musicEl);
                    const hasSfxSlider = Boolean(sfxEl);
                    const audioVisibleImmediate = Boolean(musicEl && sfxEl && sfxEl.getBoundingClientRect().height > 0 && sfxEl.getBoundingClientRect().bottom <= rect.bottom);
                    // Tab 4: System
                    modal.querySelector('[data-settings-tab="system"]')?.click();
                    const quickBtns = Array.from(modal.querySelectorAll('[data-ref="settingsQuickAccess"] button'));
                    // Return to default Gameplay tab
                    modal.querySelector('[data-settings-tab="gameplay"]')?.click();
                    const footerBtn = modal.querySelector('[data-action="reset"]');
                    const fRect = footerBtn ? footerBtn.getBoundingClientRect() : null;
                    const changelogBackdrop = document.querySelector('[data-ref="changelogModal"]');
                    const settingsBackdrop = document.querySelector('[data-ref="settingsModal"]');
                    const changelogStyle = changelogBackdrop ? getComputedStyle(changelogBackdrop) : null;
                    const settingsStyle = settingsBackdrop ? getComputedStyle(settingsBackdrop) : null;
                    return {
                        width: rect.width,
                        height: rect.height,
                        top: rect.top,
                        bottom: rect.bottom,
                        left: rect.left,
                        right: rect.right,
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        tabCount: tabBtns.length,
                        diffPillCount: diffBtns.length,
                        allegiancePillCount: facBtns.length,
                        hudPresetPillCount: hudPresetBtns.length,
                        hudPresetPillsValid,
                        audioVisibleImmediate,
                        quickAccessCount: quickBtns.length,
                        pillsUnclipped,
                        poiToggles,
                        poiPresets,
                        hasMusicSlider,
                        hasSfxSlider,
                        footerBottom: fRect ? fRect.bottom : 0,
                        changelogHiddenInDom: Boolean(
                            changelogBackdrop &&
                            changelogBackdrop.classList.contains('hidden') &&
                            changelogStyle &&
                            changelogStyle.display === 'none'
                        ),
                        settingsVisibleInDom: Boolean(
                            settingsBackdrop &&
                            !settingsBackdrop.classList.contains('hidden') &&
                            settingsStyle &&
                            settingsStyle.display !== 'none'
                        ),
                    };
                }"""
            )
            # Verify SettingsModal unclipped at 1024x768 tablet viewport as well
            page.set_viewport_size({"width": 1024, "height": 768})
            s10_tablet_layout = page.evaluate(
                """() => {
                    const modal = document.querySelector('[data-ref="settingsModal"] .gvec-panel');
                    if (!modal) return null;
                    const rect = modal.getBoundingClientRect();
                    const diffBtns = Array.from(modal.querySelectorAll('[data-seg="difficulty"] [data-val]'));
                    const facBtns = Array.from(modal.querySelectorAll('[data-seg="allegianceFaction"] [data-val]'));
                    const pillsUnclipped = [...diffBtns, ...facBtns].every((el) => {
                        const pr = el.getBoundingClientRect();
                        return pr.width > 40 && pr.height > 16 && pr.left >= rect.left && pr.right <= rect.right && pr.top >= rect.top && pr.bottom <= rect.bottom;
                    });
                    modal.querySelector('[data-settings-tab="hud"]')?.click();
                    const hudPresetBtns = Array.from(modal.querySelectorAll('[data-seg="hudPreset"] [data-val]'));
                    const hudPresetPillsValid = hudPresetBtns.length === 3 && hudPresetBtns.every((el) => {
                        const pr = el.getBoundingClientRect();
                        return pr.width > 40 && pr.height > 16 && pr.left >= rect.left && pr.right <= rect.right;
                    });
                    modal.querySelector('[data-settings-tab="gameplay"]')?.click();
                    const footerBtn = modal.querySelector('[data-action="reset"]');
                    const fRect = footerBtn ? footerBtn.getBoundingClientRect() : null;
                    return {
                        width: rect.width,
                        height: rect.height,
                        top: rect.top,
                        bottom: rect.bottom,
                        left: rect.left,
                        right: rect.right,
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        diffPillCount: diffBtns.length,
                        allegiancePillCount: facBtns.length,
                        hudPresetPillCount: hudPresetBtns.length,
                        hudPresetPillsValid,
                        pillsUnclipped,
                        footerBottom: fRect ? fRect.bottom : 0,
                    };
                }"""
            )
            page.set_viewport_size({"width": 1280, "height": 720})
            shot_reports.append(
                {
                    "shot": "10_settings_modal",
                    "png": inspect_png(s10_path),
                    "stats": s10_stats,
                    "layout1280": s10_layout,
                    "layout1024": s10_tablet_layout,
                }
            )

            # Shot 11: Faction Relay Gate mid-dispatch (65m sky telegraph beacon, Tab-locked Relay Gate HP bar,
            # emerging Enforcer, and pulsing gate marker on bottom-right Vector Minimap)
            relay_demo = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setSettingsOpen(false);
                    d.setAllegiance('architects');
                    d.teleportTo(-320, -320, 0.0);
                    d.setTelemetryVisible(false);
                    return d.stageRelayGateDispatchDemo();
                }"""
            )
            if not relay_demo:
                raise AssertionError("Shot 11 Relay Gate dispatch demo setup failed.")
            s11_path = OUT_DIR / "11_relay_gate_dispatch.png"
            capture_png(cdp, page, s11_path)
            s11_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            page.evaluate("() => window.__GLOW_DEBUG__.setAllegiance('weavers')")
            shot_reports.append(
                {
                    "shot": "11_relay_gate_dispatch",
                    "png": inspect_png(s11_path),
                    "stats": s11_stats,
                    "relayDemo": relay_demo,
                }
            )

            # Shot 12: High-Sheen 6-Sided Mirror Monolith & Energy Bolt Ricochet with Cyan-White Prism Sparks
            ricochet_demo = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    return d.stageMirrorRicochetDemo();
                }"""
            )
            if not ricochet_demo or not ricochet_demo.get("fired"):
                raise AssertionError(f"Shot 12 Mirror Ricochet demo setup failed: {ricochet_demo}")
            wait_frames(page, 1)
            s12_path = OUT_DIR / "12_mirror_ricochet.png"
            capture_png(cdp, page, s12_path)
            s12_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "12_mirror_ricochet",
                    "png": inspect_png(s12_path),
                    "stats": s12_stats,
                    "ricochetDemo": ricochet_demo,
                }
            )

            # Shot 13: Full-Screen Interactive Tactical World Map (M Key, mutually exclusive with Settings/Changelog)
            page.evaluate("() => window.__GLOW_DEBUG__.setWorldMapOpen(true)")
            s13_path = OUT_DIR / "13_tactical_world_map.png"
            capture_png(cdp, page, s13_path)
            s13_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {"shot": "13_tactical_world_map", "png": inspect_png(s13_path), "stats": s13_stats}
            )

            # Shot 14: Inside Combinatorial Enterable Indoor Megastructure (soaring vaulted ribs,
            # skylight shafts, grounded columns, and climbable interior ramp/mezzanine)
            s14_mega = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setWorldMapOpen(false);
                    d.setTelemetryVisible(false);
                    const info = d.teleportToMegastructureInterior(-2, -2, false);
                    d.setZoom(0.62);
                    return info;
                }"""
            )
            if not s14_mega:
                raise AssertionError("Shot 14 megastructure interior teleport failed.")
            s14_path = OUT_DIR / "14_indoor_megastructure_interior.png"
            capture_png(cdp, page, s14_path)
            s14_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "14_indoor_megastructure_interior",
                    "png": inspect_png(s14_path),
                    "stats": s14_stats,
                    "megastructure": s14_mega,
                }
            )

            # Shot 15: Indoor Multi-Support Vault Collapse Cascade (blasting Stage-0 columns inside
            # the vaulted megastructure cascades overhead ribs, vault bays & mezzanine into tumbling bodies)
            s15_collapse = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setTelemetryVisible(true);
                    return d.stageMegastructureCollapseDemo(-2, -2);
                }"""
            )
            if not s15_collapse:
                raise AssertionError("Shot 15 megastructure indoor collapse staging failed.")
            wait_frames(page, 1)
            s15_path = OUT_DIR / "15_indoor_upper_tier_and_collapse.png"
            capture_png(cdp, page, s15_path)
            s15_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "15_indoor_upper_tier_and_collapse",
                    "png": inspect_png(s15_path),
                    "stats": s15_stats,
                    "collapse": s15_collapse,
                }
            )

            # Shot 16: Grand Plan Incremental Builder + Cross-Faction Grafted Wings & Spire Crown +
            # Glowing 90-degree Orthogonal Data Streams + Ambient Sky-Bus Trains + Pulsing Minimap Grand Plan Icon
            s16_gp = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    return d.stageGrandPlanAndDataStreamDemo(-3, -2);
                }"""
            )
            if not s16_gp:
                raise AssertionError("Shot 16 Grand Plan & Data Streams staging failed.")
            s16_path = OUT_DIR / "16_grand_plan_and_data_streams.png"
            capture_png(cdp, page, s16_path)
            s16_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "16_grand_plan_and_data_streams",
                    "png": inspect_png(s16_path),
                    "stats": s16_stats,
                    "grandPlanDemo": s16_gp,
                }
            )

            # Shot 17: Driving directly along the (0, -160) Valley-Spanning Y-Portal Sky-Viaduct framed by
            # soaring 88-122m Origami mountain peaks and jagged far-horizon alpine skyline
            page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setTelemetryVisible(false);
                    d.teleportTo(-10.8, -106, -0.18, 8.0);
                    d.setZoom(0.78);
                    d.setForwardSpeed(40);
                }"""
            )
            s17_path = OUT_DIR / "17_sky_viaduct_and_mountains.png"
            capture_png(cdp, page, s17_path)
            s17_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "17_sky_viaduct_and_mountains",
                    "png": inspect_png(s17_path),
                    "stats": s17_stats,
                }
            )

            # Shot 18: Standing on the deep valley floor underneath the (0, -160) Sky-Viaduct
            # looking along the splayed twin Y-portal piers and up toward the glowing viaduct keel & peaks
            page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.teleportTo(-4.5, -142, 0.22, -16.0);
                    d.setZoom(0.84);
                    d.setForwardSpeed(0);
                }"""
            )
            # Gentle middle-drag orbit & upward pitch peek to frame the overhead Y-portal viaduct arch
            page.mouse.move(640, 360)
            page.mouse.down(button="middle")
            page.mouse.move(585, 255, steps=3)
            page.mouse.up(button="middle")
            s18_path = OUT_DIR / "18_under_viaduct_valley_floor.png"
            capture_png(cdp, page, s18_path)
            s18_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "18_under_viaduct_valley_floor",
                    "png": inspect_png(s18_path),
                    "stats": s18_stats,
                }
            )

            # Shot 19: [2] Hover-Prism hovering & firing cyan Vector Beam Cutter reflecting off a Mirror Monolith
            s19_beam = page.evaluate("() => window.__GLOW_DEBUG__.stageHoverPrismBeamDemo()")
            if not s19_beam or not s19_beam.get("beamActive"):
                raise AssertionError(f"Shot 19 Hover-Prism beam demo failed: {s19_beam}")
            s19_path = OUT_DIR / "19_hover_prism_beam_ricochet.png"
            capture_png(cdp, page, s19_path)
            s19_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "19_hover_prism_beam_ricochet",
                    "png": inspect_png(s19_path),
                    "stats": s19_stats,
                    "beamDemo": s19_beam,
                }
            )

            # Shot 20: [3] Delta-Wing banking high over Origami mountains firing 3-target Shatter Salvo + twin wingtip trails
            s20_delta = page.evaluate("() => window.__GLOW_DEBUG__.stageDeltaWingFlightDemo()")
            if not s20_delta or not s20_delta.get("salvoFired"):
                raise AssertionError(f"Shot 20 Delta-Wing flight salvo demo failed: {s20_delta}")
            s20_path = OUT_DIR / "20_delta_wing_flight_salvo.png"
            capture_png(cdp, page, s20_path)
            s20_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "20_delta_wing_flight_salvo",
                    "png": inspect_png(s20_path),
                    "stats": s20_stats,
                    "deltaDemo": s20_delta,
                }
            )

            # Shot 21: [4] Siege Monolith firing 16m Seismic Shockwave Ring shattering support columns
            s21_siege = page.evaluate("() => window.__GLOW_DEBUG__.stageSiegeShockwaveDemo()")
            if not s21_siege or not s21_siege.get("fired"):
                raise AssertionError(f"Shot 21 Siege Monolith shockwave demo failed: {s21_siege}")
            s21_path = OUT_DIR / "21_siege_monolith_shockwave.png"
            capture_png(cdp, page, s21_path)
            s21_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "21_siege_monolith_shockwave",
                    "png": inspect_png(s21_path),
                    "stats": s21_stats,
                    "siegeDemo": s21_siege,
                }
            )

            # Shot 22: Close-up of a glowing floating World Relic Shrine with pulsing halo & crystal
            s22_relic = page.evaluate("() => window.__GLOW_DEBUG__.stageRelicAndVaultDemo()")
            if not s22_relic:
                raise AssertionError("Shot 22 Relic Shrine & Vault demo failed.")
            s22_path = OUT_DIR / "22_relic_shrine_and_vault.png"
            capture_png(cdp, page, s22_path)
            s22_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "22_relic_shrine_and_vault",
                    "png": inspect_png(s22_path),
                    "stats": s22_stats,
                    "relicDemo": s22_relic,
                }
            )

            # Shot 23: Rift Updraft Advertising — 18-26m rising cyan-amber chevron energy plumes above a real fault rift rim
            s23_rift = page.evaluate("() => window.__GLOW_DEBUG__.stageRiftUpdraftDemo()")
            if not s23_rift:
                raise AssertionError("Shot 23 Rift Updraft Plumes demo failed.")
            s23_path = OUT_DIR / "23_rift_updraft_plumes.png"
            capture_png(cdp, page, s23_path)
            s23_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "23_rift_updraft_plumes",
                    "png": inspect_png(s23_path),
                    "stats": s23_stats,
                    "riftDemo": s23_rift,
                }
            )

            # Shot 24: Deforming Electromagnetic Abyss Trampoline & Vertical Plasma Jet Slingshot
            s24_abyss = page.evaluate("() => window.__GLOW_DEBUG__.stageAbyssTrampolineJetDemo()")
            if not s24_abyss:
                raise AssertionError("Shot 24 Abyss Trampoline Jet demo failed.")
            s24_path = OUT_DIR / "24_abyss_trampoline_jet.png"
            capture_png(cdp, page, s24_path)
            s24_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "24_abyss_trampoline_jet",
                    "png": inspect_png(s24_path),
                    "stats": s24_stats,
                    "abyssDemo": s24_abyss,
                }
            )

            # Shot 25: Vivid Emerald Kinetic Elastic Repulse Bumper squash/snap + emerald shock ring + overspeed slingshot
            s25_bumper = page.evaluate("() => window.__GLOW_DEBUG__.stageElasticBumperDemo()")
            if not s25_bumper:
                raise AssertionError("Shot 25 Elastic Bumper Slingshot demo failed.")
            s25_path = OUT_DIR / "25_elastic_bumper_slingshot.png"
            capture_png(cdp, page, s25_path)
            s25_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "25_elastic_bumper_slingshot",
                    "png": inspect_png(s25_path),
                    "stats": s25_stats,
                    "bumperDemo": s25_bumper,
                }
            )

            # Shot 26: Driving inside the curated 152m Origami Mountain Bore Tunnel (hexagonal ribs, racing strips, portal)
            s26_tunnel = page.evaluate("() => window.__GLOW_DEBUG__.teleportToTunnel(-1, 0)")
            if not s26_tunnel:
                raise AssertionError("Shot 26 Mountain Bore Tunnel teleport failed.")
            s26_path = OUT_DIR / "26_mountain_bore_tunnel.png"
            capture_png(cdp, page, s26_path)
            s26_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "26_mountain_bore_tunnel",
                    "png": inspect_png(s26_path),
                    "stats": s26_stats,
                    "tunnelDemo": s26_tunnel,
                }
            )

            # Shot 27: Wide dramatic vista framing the colossal 208m Tilted Broken Halo Ring towering across the skyline
            s27_cp = page.evaluate("() => window.__GLOW_DEBUG__.teleportToCenterpiece(1, -2)")
            if not s27_cp:
                raise AssertionError("Shot 27 Colossal Regional Centerpiece vista teleport failed.")
            s27_path = OUT_DIR / "27_colossal_centerpiece_vista.png"
            capture_png(cdp, page, s27_path)
            s27_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "27_colossal_centerpiece_vista",
                    "png": inspect_png(s27_path),
                    "stats": s27_stats,
                    "centerpieceDemo": s27_cp,
                }
            )

            # Shot 28: [E] Direct Builder Overcharge + 90° Data Stream + Expanding Sync Rings +
            # Active Faction Signal Tracker Card + Contextual [E] Prompt + Onboarding Banner + Minimap Waypoint
            s28_sync = page.evaluate("() => window.__GLOW_DEBUG__.stageSyncAndSignalDemo()")
            if not s28_sync or not s28_sync.get("overchargeOk"):
                raise AssertionError(f"Shot 28 Sync & Signal demo failed: {s28_sync}")
            s28_path = OUT_DIR / "28_actor_sync_and_signal.png"
            capture_png(cdp, page, s28_path)
            s28_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            s28_layout = page.evaluate(
                """() => {
                    const rect = (sel) => {
                        const el = document.querySelector(sel);
                        if (!el) return null;
                        const r = el.getBoundingClientRect();
                        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
                    };
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        syncPrompt: rect('[data-ref="syncPrompt"]'),
                        onboarding: rect('[data-ref="onboardingGuide"]'),
                        boostDock: rect('[data-ref="boostDock"]'),
                        formStrip: rect('[data-ref="formStrip"]'),
                        integrityBar: rect('[data-ref="integrityBox"]'),
                    };
                }"""
            )
            shot_reports.append(
                {
                    "shot": "28_actor_sync_and_signal",
                    "png": inspect_png(s28_path),
                    "stats": s28_stats,
                    "syncDemo": s28_sync,
                    "layout": s28_layout,
                }
            )

            # Shot 29: Full [H] Vector UI Field Guide Modal (3 Material Rules, 4 Morph Forms, [E] Direct Sync, Keybinds)
            page.evaluate("() => window.__GLOW_DEBUG__.setFieldGuideOpen(true)")
            s29_path = OUT_DIR / "29_field_guide_modal.png"
            capture_png(cdp, page, s29_path)
            s29_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "29_field_guide_modal",
                    "png": inspect_png(s29_path),
                    "stats": s29_stats,
                }
            )

            # Shot 30: iPad/Tablet Landscape Viewport (1024x768) with Full Touch Controls Active in Hover-Prism
            # (verifies virtual thumbstick, AUTO toggle, Fire/Ability/Boost/Ascend/Down/Lock/Sync cluster,
            # Boost Dock, Form Strip, Integrity Bar, Corner Minimap, and clean top HUD with zero overlap or clipping)
            page.set_viewport_size({"width": 1024, "height": 768})
            page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setFieldGuideOpen(false);
                    d.setTelemetryVisible(false);
                    d.morphForm('hover_prism', true);
                    d.teleportTo(0, 36, 0);
                    d.setZoom(0.76);
                    d.setForwardSpeed(0);
                    d.setTouchControlsMode('on');
                }"""
            )
            wait_frames(page, 2)
            s30_layout = page.evaluate(
                """() => {
                    const rect = (sel) => {
                        const el = document.querySelector(sel);
                        if (!el) return null;
                        const cs = getComputedStyle(el);
                        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) <= 0.01) {
                            return null;
                        }
                        const r = el.getBoundingClientRect();
                        if (r.width <= 0 || r.height <= 0) return null;
                        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
                    };
                    const dockBoostBtn = document.querySelector('[data-ref="boostDock"] .gvec-bdock-boost');
                    const dockBoostStyle = dockBoostBtn ? getComputedStyle(dockBoostBtn) : null;
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        boostDock: rect('[data-ref="boostDock"]'),
                        boostDockBoostHidden: Boolean(dockBoostStyle && dockBoostStyle.display === 'none'),
                        formStrip: rect('[data-ref="formStrip"]'),
                        integrityBar: rect('[data-ref="integrityBox"]'),
                        onboarding: rect('[data-ref="onboardingGuide"]'),
                        leftStick: rect('.glow-touch-stick-zone'),
                        autoRunBtn: rect('[data-ref="autoRunBtn"]'),
                        primaryStack: rect('.glow-touch-primary-stack'),
                        abilityBtn: rect('[data-ref="abilityBtn"]'),
                        upperStack: rect('.glow-touch-upper-stack'),
                        minimap: rect('.glow-minimap-widget'),
                        topActions: rect('.glow-hud-top-actions'),
                        biomeBanner: rect('[data-ref="biomeBanner"]'),
                    };
                }"""
            )
            s30_path = OUT_DIR / "30_tablet_touch_controls.png"
            capture_png(cdp, page, s30_path)
            s30_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "30_tablet_touch_controls",
                    "png": inspect_png(s30_path, expected_size=(1024, 768)),
                    "stats": s30_stats,
                    "layout": s30_layout,
                }
            )

            # Restore 1280x720 desktop viewport for Shots 31–35 (Co-Op Remote Pilots, Lobby, AI Pilots & Match Modes)
            page.set_viewport_size({"width": 1280, "height": 720})

            # Shot 31: Staged 4-Form Co-Op Remote Pilots (Cycle Host, Delta-Wing Flyer, Siege Hover-Tank)
            # with floating callsign badges, Room Pill, and Corner Minimap winged pilot chevrons
            s31_demo = page.evaluate("() => window.__GLOW_DEBUG__.stageRemotePilotsDemo()")
            s31_path = OUT_DIR / "31_remote_pilots_coop.png"
            capture_png(cdp, page, s31_path)
            s31_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "31_remote_pilots_coop",
                    "png": inspect_png(s31_path),
                    "stats": s31_stats,
                    "demo": s31_demo,
                }
            )

            # Shot 32: 2-Column Coalition War Room Lobby ([P]) — verify 1280x720 AND 1024x768 viewport fit + all 4 rule strips
            page.evaluate("() => window.__GLOW_DEBUG__.setMultiplayerModalOpen(true)")
            wait_frames(page, 6)
            s32_path = OUT_DIR / "32_multiplayer_lobby_modal.png"
            capture_png(cdp, page, s32_path)
            s32_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            s32_layout_1280 = page.evaluate(
                """() => {
                    const panel = document.querySelector('.gvec-mp-panel');
                    const launch = document.querySelector('[data-ref="launchBtn"]');
                    const hangar = document.querySelector('[data-ref="openHangarBtn"]');
                    const drawerBody = document.querySelector('[data-ref="rulesDrawerBody"]');
                    const summaryChip = document.querySelector('[data-ref="rulesSummaryChip"]');
                    const drawerToggle = document.querySelector('[data-action="toggle-rules-drawer"]');
                    const collapsedByDefault = Boolean(drawerBody && drawerBody.classList.contains('collapsed'));
                    const summaryText = (summaryChip?.textContent || '').trim();
                    if (drawerToggle && collapsedByDefault) drawerToggle.click();
                    const expandedOnClick = Boolean(drawerBody && !drawerBody.classList.contains('collapsed'));
                    const segs = ['campaignStyle', 'combatRule', 'unlockRule', 'aiBackfill'].map(
                        (s) => Boolean(document.querySelector(`.gvec-seg-group[data-seg="${s}"]`))
                    );
                    if (drawerToggle && expandedOnClick) drawerToggle.click();
                    const pr = panel ? panel.getBoundingClientRect() : null;
                    const lr = launch ? launch.getBoundingClientRect() : null;
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        panelRect: pr ? { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom } : null,
                        launchRect: lr ? { left: lr.left, right: lr.right, top: lr.top, bottom: lr.bottom } : null,
                        hangarFound: Boolean(hangar),
                        allFourRuleStrips: segs.every(Boolean),
                        rulesDrawerCollapsedByDefault: collapsedByDefault,
                        rulesDrawerExpandedOnClick: expandedOnClick,
                        rulesSummaryText: summaryText,
                    };
                }"""
            )
            page.set_viewport_size({"width": 1024, "height": 768})
            wait_frames(page, 1)
            s32_layout_1024 = page.evaluate(
                """() => {
                    const panel = document.querySelector('.gvec-mp-panel');
                    const launch = document.querySelector('[data-ref="launchBtn"]');
                    const pr = panel ? panel.getBoundingClientRect() : null;
                    const lr = launch ? launch.getBoundingClientRect() : null;
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        panelRect: pr ? { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom } : null,
                        launchRect: lr ? { left: lr.left, right: lr.right, top: lr.top, bottom: lr.bottom } : null,
                    };
                }"""
            )
            page.set_viewport_size({"width": 1280, "height": 720})
            wait_frames(page, 1)
            s32_editable_ctx = page.evaluate(
                """() => {
                    const input = document.querySelector('[data-ref="joinCodeInput"]');
                    if (!input) return { found: false, defaultPrevented: true };
                    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
                    input.dispatchEvent(ev);
                    return { found: true, defaultPrevented: ev.defaultPrevented };
                }"""
            )
            shot_reports.append(
                {
                    "shot": "32_multiplayer_lobby_modal",
                    "png": inspect_png(s32_path),
                    "stats": s32_stats,
                    "layout1280": s32_layout_1280,
                    "layout1024": s32_layout_1024,
                    "editableContextMenu": s32_editable_ctx,
                }
            )

            # Shot 33: 4-Form Autonomous AI Pilots + [E] Escort Wingman Handshake Ring + [AI] Callsigns + Minimap Chevrons
            s33_demo = page.evaluate("() => window.__GLOW_DEBUG__.stageAiPilotEscortDemo()")
            s33_path = OUT_DIR / "33_ai_pilots_wingman.png"
            capture_png(cdp, page, s33_path)
            s33_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "33_ai_pilots_wingman",
                    "png": inspect_png(s33_path),
                    "stats": s33_stats,
                    "demo": s33_demo,
                }
            )

            # Shot 34: Coalition Grid War Frontline (flipped Border Checkpoints, Frontline Beacon, Coalition Tug-of-War HUD)
            s34_demo = page.evaluate("() => window.__GLOW_DEBUG__.stageCoalitionGridWarDemo()")
            s34_path = OUT_DIR / "34_coalition_grid_war_frontline.png"
            capture_png(cdp, page, s34_path)
            s34_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "34_coalition_grid_war_frontline",
                    "png": inspect_png(s34_path),
                    "stats": s34_stats,
                    "demo": s34_demo,
                }
            )

            # Shot 35: Citadel Assault + Active Nexus Conduit Surge (140m golden sky-beacon, Fast-Match HUD, 6 Balanced AI Commanders)
            s35_demo = page.evaluate("() => window.__GLOW_DEBUG__.stageCitadelAssaultDemo()")
            s35_path = OUT_DIR / "35_citadel_assault_nexus_surge.png"
            capture_png(cdp, page, s35_path)
            s35_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "35_citadel_assault_nexus_surge",
                    "png": inspect_png(s35_path),
                    "stats": s35_stats,
                    "demo": s35_demo,
                }
            )

            # Shot 36: Full [B] Core Subroutines & Overclocks Modal (live Quanta, Drain Q/s, Load ×M, Run Time, Tier pips & Overclocks)
            s36_demo = page.evaluate("() => window.__GLOW_DEBUG__.stageSubroutinesModalDemo()")
            s36_path = OUT_DIR / "36_subroutines_modal.png"
            capture_png(cdp, page, s36_path)
            s36_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "36_subroutines_modal",
                    "png": inspect_png(s36_path),
                    "stats": s36_stats,
                    "demo": s36_demo,
                }
            )

            # Shot 37: Mirror Resonance AoE Shockwave erupting off a Mirror Monolith + Tier 1 Cyan, Tier 2 Gold/Amber, Tier 3 Magenta-White Quanta
            page.evaluate("() => window.__GLOW_DEBUG__.setUpgradeModalOpen(false)")
            page.wait_for_timeout(320)
            s37_demo = page.evaluate("() => window.__GLOW_DEBUG__.stageMirrorResonanceAndQuantaDemo()")
            s37_path = OUT_DIR / "37_mirror_resonance_aoe_and_quanta.png"
            capture_png(cdp, page, s37_path)
            s37_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "37_mirror_resonance_aoe_and_quanta",
                    "png": inspect_png(s37_path),
                    "stats": s37_stats,
                    "demo": s37_demo,
                }
            )

            # Shot 38: NORMAL Mode 4.5s Base Reassembly Holographic Reconstruction Bar + Scanning Rings (Quanta Purged · Standby)
            s38_demo = page.evaluate("() => window.__GLOW_DEBUG__.stageNormalBaseReassemblyDemo()")
            s38_path = OUT_DIR / "38_normal_base_reassembly.png"
            capture_png(cdp, page, s38_path)
            s38_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "38_normal_base_reassembly",
                    "png": inspect_png(s38_path),
                    "stats": s38_stats,
                    "demo": s38_demo,
                }
            )

            # Shot 39: Animated Field Manual Chapter 2 (3 Materials — live Obsidian / Chrome Mirror AoE / Emerald Elastic canvas)
            page.evaluate("() => window.__GLOW_DEBUG__.openFieldGuideChapter('materials')")
            wait_frames(page, 1)
            s39_path = OUT_DIR / "39_animated_manual_materials.png"
            capture_png(cdp, page, s39_path)
            s39_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "39_animated_manual_materials",
                    "png": inspect_png(s39_path),
                    "stats": s39_stats,
                }
            )

            # Shot 40: Animated Field Manual Chapter 3 (4 Morph Forms — interactive 4-Form Morph Showcase Stage)
            page.evaluate("() => window.__GLOW_DEBUG__.openFieldGuideChapter('forms')")
            wait_frames(page, 1)
            s40_path = OUT_DIR / "40_animated_manual_forms.png"
            capture_png(cdp, page, s40_path)
            s40_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "40_animated_manual_forms",
                    "png": inspect_png(s40_path),
                    "stats": s40_stats,
                }
            )

            # Shot 41: Live Citadel Assault Mode Start — Bold Mode Briefing + 3-2-1 Countdown,
            # Live 3D Projected Frontline Objective Waypoint Diamond & 6 Balanced Coalition AI Commanders
            page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setFieldGuideOpen(false);
                    d.setTelemetryVisible(false);
                    d.startMode('sandbox');
                    d.setZoom(0.8);
                    d.setMatchMode('citadel_assault', {
                        rules: {
                            combatRule: 'coalition_pvp',
                            unlockRule: 'fast_match',
                            aiBackfill: 'full_war',
                        },
                    });
                }"""
            )
            wait_frames(page, 1)
            s41_path = OUT_DIR / "41_mode_briefing_and_waypoint.png"
            capture_png(cdp, page, s41_path)
            s41_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "41_mode_briefing_and_waypoint",
                    "png": inspect_png(s41_path),
                    "stats": s41_stats,
                }
            )

            # Shot 42: Celebratory Form Unlock Fanfare (v0.016) — Glowing [3] DELTA WING UNLOCKED Holo-Banner,
            # Pulsing [3] DELTA NEW Form Strip Spotlight & 3D Vertical Triumph Pillar + Triple Rising Holo-Rings + Spiral Sparks
            s42_demo = page.evaluate("() => window.__GLOW_DEBUG__.triggerCelebrationDemo('delta_wing')")
            s42_path = OUT_DIR / "42_form_unlock_celebration.png"
            capture_png(cdp, page, s42_path)
            s42_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "42_form_unlock_celebration",
                    "png": inspect_png(s42_path),
                    "stats": s42_stats,
                    "demo": s42_demo,
                }
            )

            # Shot 43: Live 3D Proximity HUD World Markers (v0.017) — Open Origami Reach vista framing multiple
            # live projected POI pills (Relic Shrine / Blueprint Vault / Centerpiece / Bore Tunnel / Grand Plan)
            # with zero clutter over the crosshair, Form Strip, or Minimap, plus live setPoiHudCategory toggle check.
            s43_setup = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setSettingsOpen(false);
                    d.setTelemetryVisible(false);
                    d.startMode('sandbox');
                    d.setAiPilotCount(0);
                    d.morphForm('cycle', true);
                    d.setZoom(0.76);
                    // Ensure defaults (5 ON, 3 OFF)
                    d.setPoiHudCategory('relic_shrine', true);
                    d.setPoiHudCategory('blueprint_vault', true);
                    d.setPoiHudCategory('regional_centerpiece', true);
                    d.setPoiHudCategory('mountain_tunnel', true);
                    d.setPoiHudCategory('grand_plan', true);
                    d.setPoiHudCategory('relay_gate', false);
                    d.setPoiHudCategory('megastructure', false);
                    d.setPoiHudCategory('elastic_bumper', false);

                    // Pick best open-horizon vantage in Origami Reach showing >= 2 live 3D proximity POI markers
                    const vantages = [
                        { x: -12, z: -28, yaw: 0.22 },
                        { x: 0, z: 12, yaw: 0.12 },
                        { x: -32, z: -18, yaw: 0.45 },
                        { x: 18, z: -48, yaw: -0.18 },
                        { x: -18, z: -85, yaw: 0.08 },
                    ];
                    let best = vantages[0];
                    let bestCount = -1;
                    for (const v of vantages) {
                        d.teleportTo(v.x, v.z, v.yaw);
                        const c = d.getStats().visiblePoiHudMarkers;
                        if (c > bestCount) {
                            bestCount = c;
                            best = v;
                        }
                    }
                    d.teleportTo(best.x, best.z, best.yaw);
                    const markers = Array.from(document.querySelectorAll('.gvec-poi-marker'))
                        .filter((el) => el.style.display !== 'none')
                        .map((el) => ({
                            category: el.dataset.category || '',
                            text: (el.textContent || '').trim(),
                        }));
                    return { best, bestCount, markers };
                }"""
            )
            s43_path = OUT_DIR / "43_proximity_hud_markers.png"
            capture_png(cdp, page, s43_path)
            s43_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            # Verify live per-category toggle immediately hides markers when disabled and restores cleanly
            s43_toggle_check = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    const before = d.getStats().visiblePoiHudMarkers;
                    for (const cat of [
                        'relic_shrine',
                        'blueprint_vault',
                        'regional_centerpiece',
                        'mountain_tunnel',
                        'grand_plan',
                    ]) {
                        d.setPoiHudCategory(cat, false);
                    }
                    const afterDisable = d.getStats().visiblePoiHudMarkers;
                    for (const cat of [
                        'relic_shrine',
                        'blueprint_vault',
                        'regional_centerpiece',
                        'mountain_tunnel',
                        'grand_plan',
                    ]) {
                        d.setPoiHudCategory(cat, true);
                    }
                    const afterRestore = d.getStats().visiblePoiHudMarkers;
                    return { before, afterDisable, afterRestore };
                }"""
            )
            shot_reports.append(
                {
                    "shot": "43_proximity_hud_markers",
                    "png": inspect_png(s43_path),
                    "stats": s43_stats,
                    "setup": s43_setup,
                    "toggleCheck": s43_toggle_check,
                }
            )

            # Shot 45: Clickable On-Screen Boost, Overclock, Overdrive & Field Repair Dock
            # ([SHIFT] BOOST, [Z] TWIN BOLT, [X] LIGHT WAKE, [V] OVERDRIVE, [G] REPAIR, [B] ALL) stacked cleanly above Form Strip
            s45_demo = page.evaluate("() => window.__GLOW_DEBUG__.stageBoostDockActiveDemo()")
            s45_path = OUT_DIR / "45_boost_dock_active.png"
            capture_png(cdp, page, s45_path)
            s45_layout = page.evaluate(
                """() => {
                    const rect = (sel) => {
                        const el = document.querySelector(sel);
                        if (!el) return null;
                        const r = el.getBoundingClientRect();
                        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
                    };
                    const dock = document.querySelector('[data-ref="boostDock"]');
                    const boostBtn = document.querySelector('[data-ref="boostBtn"]');
                    const oc0 = document.querySelector('[data-ref="overclockSlot0"]');
                    const oc1 = document.querySelector('[data-ref="overclockSlot1"]');
                    const overdriveBtn = document.querySelector('[data-ref="overdriveBtn"]');
                    const repairBtn = document.querySelector('[data-ref="repairBtn"]');
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        dock: rect('[data-ref="boostDock"]'),
                        formStrip: rect('[data-ref="formStrip"]'),
                        integrityBar: rect('[data-ref="integrityBox"]'),
                        overdriveRect: rect('[data-ref="overdriveBtn"]'),
                        repairRect: rect('[data-ref="repairBtn"]'),
                        boostActive: Boolean(boostBtn && boostBtn.classList.contains('active')),
                        oc0Active: Boolean(oc0 && oc0.classList.contains('active')),
                        oc1Active: Boolean(oc1 && oc1.classList.contains('active')),
                        overdriveActive: Boolean(overdriveBtn && overdriveBtn.classList.contains('active')),
                        repairPresent: Boolean(repairBtn),
                        dockHidden: Boolean(!dock || dock.classList.contains('hidden')),
                    };
                }"""
            )
            s45_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")

            # v0.020 Global Right-Click & Middle-Click Capture + Seamless RMB Steering Over HUD Verification
            rmb_capture_check = page.evaluate(
                """() => {
                    const selectors = [
                        '#glow-canvas',
                        '.gvec-bdock-pill',
                        '.glow-form-slot',
                        '.glow-minimap-widget',
                        '.gvec-icon-btn',
                    ];
                    const results = {};
                    for (const sel of selectors) {
                        const el = document.querySelector(sel);
                        if (!el) {
                            results[sel] = { found: false };
                            continue;
                        }
                        const ctxEv = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
                        el.dispatchEvent(ctxEv);
                        const rmbDownEv = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 });
                        el.dispatchEvent(rmbDownEv);
                        const rmbUpEv = new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 2 });
                        window.dispatchEvent(rmbUpEv);
                        const mmbDownEv = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 1 });
                        el.dispatchEvent(mmbDownEv);
                        const mmbUpEv = new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 1 });
                        window.dispatchEvent(mmbUpEv);
                        const mmbAuxEv = new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 });
                        el.dispatchEvent(mmbAuxEv);
                        results[sel] = {
                            found: true,
                            contextmenuPrevented: ctxEv.defaultPrevented,
                            rmbMousedownPrevented: rmbDownEv.defaultPrevented,
                            mmbMousedownPrevented: mmbDownEv.defaultPrevented,
                            mmbAuxclickPrevented: mmbAuxEv.defaultPrevented,
                        };
                    }
                    const boostBtn = document.querySelector('[data-ref="boostBtn"]');
                    const r = boostBtn ? boostBtn.getBoundingClientRect() : null;
                    return {
                        targets: results,
                        boostBtnCenter: r ? { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 } : null,
                        yawBefore: window.__GLOW_DEBUG__.getStats().yaw,
                    };
                }"""
            )
            btn_center = rmb_capture_check.get("boostBtnCenter")
            if btn_center:
                page.mouse.move(btn_center["x"], btn_center["y"])
                page.mouse.down(button="right")
                page.mouse.move(btn_center["x"] - 90, btn_center["y"], steps=2)
                wait_frames(page, 1)
                page.mouse.up(button="right")
            rmb_capture_check["yawAfter"] = page.evaluate("() => window.__GLOW_DEBUG__.getStats().yaw")

            shot_reports.append(
                {
                    "shot": "45_boost_dock_active",
                    "png": inspect_png(s45_path),
                    "stats": s45_stats,
                    "boostDockDemo": s45_demo,
                    "layout": s45_layout,
                    "rmbCaptureCheck": rmb_capture_check,
                }
            )

            # Shot 44: Return to Title + switch to Shot 3 (208m Tilted Broken Halo Ring cinematic orbit)
            # framing the colossal broken ring sweeping right behind the translucent chamfered Title Screen cards!
            s44_shot_id = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.returnToTitle();
                    return d.setTitleCameraShot(2);
                }"""
            )
            s44_path = OUT_DIR / "44_title_cinematic_halo.png"
            capture_png(cdp, page, s44_path)
            s44_feed = page.evaluate(
                """() => {
                    const cap = document.querySelector('[data-ref="titleFeedCaption"]');
                    return cap ? (cap.textContent || '').trim() : '';
                }"""
            )
            s44_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            page.locator('[data-ref="modeModal"]').dispatch_event("pointerdown")
            s44_audio_probe = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setSettingsOpen(true);
                    const slider = document.querySelector('[data-ref="sfxVolInput"]');
                    if (slider) {
                        slider.value = '100';
                        slider.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                    const afterMax = d.getStats();
                    if (slider) {
                        slider.value = '85';
                        slider.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                    d.setSettingsOpen(false);
                    const afterRestore = d.getStats();
                    return {
                        afterMaxGain: afterMax.gameplaySfxBusGain,
                        afterMaxMuted: afterMax.gameplaySfxMuted,
                        afterRestoreGain: afterRestore.gameplaySfxBusGain,
                    };
                }"""
            )
            shot_reports.append(
                {
                    "shot": "44_title_cinematic_halo",
                    "png": inspect_png(s44_path),
                    "stats": s44_stats,
                    "shotId": s44_shot_id,
                    "feedCaption": s44_feed,
                    "audioProbe": s44_audio_probe,
                }
            )

            # Shot 46: Grid Archives Save & Load Modal (Normal mode: autosave + 2 named saves,
            # typing & right-click contextmenu verification, unclipped 1280x720 bounds & 1:1 snapshot restore)
            s46_setup = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.clearAllSaves();
                    d.startMode('normal', { fresh: true });
                    d.teleportTo(44, -64, 0.72);
                    const autoRes = d.triggerAutosave();
                    const posBefore = d.getStats().playerPos;
                    const save1 = d.saveNamedGame('ORIGAMI EXPEDITION');
                    d.teleportTo(-52, 18, -0.8);
                    const save2 = d.saveNamedGame('HALO SCOUT');
                    d.openSaveLoadModal('normal');
                    return {
                        autoRes,
                        save1,
                        save2,
                        posBefore,
                        saveState: d.getSaveState(),
                    };
                }"""
            )
            s46_path = OUT_DIR / "46_save_load_normal.png"
            capture_png(cdp, page, s46_path)
            s46_check = page.evaluate(
                """() => {
                    const panel = document.querySelector('[data-ref="saveLoadModal"] .gvec-sl-panel');
                    const r = panel ? panel.getBoundingClientRect() : null;
                    const inputEl = document.querySelector('[data-ref="saveNameInput"]');
                    const btnEl = document.querySelector('[data-ref="saveNowBtn"]');
                    let inputCtxPrevented = null;
                    let btnCtxPrevented = null;
                    if (inputEl) {
                        const ctxIn = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
                        inputEl.dispatchEvent(ctxIn);
                        inputCtxPrevented = ctxIn.defaultPrevented;
                    }
                    if (btnEl) {
                        const ctxBtn = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
                        btnEl.dispatchEvent(ctxBtn);
                        btnCtxPrevented = ctxBtn.defaultPrevented;
                    }
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        panel: r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null,
                        inputFound: Boolean(inputEl),
                        btnFound: Boolean(btnEl),
                        inputCtxPrevented,
                        btnCtxPrevented,
                    };
                }"""
            )
            # Verify typing into saveNameInput works without closing modal or triggering hotkeys
            page.locator('[data-ref="saveNameInput"]').click()
            page.locator('[data-ref="saveNameInput"]').fill("SECTOR ARCHIVE")
            s46_typed_value = page.locator('[data-ref="saveNameInput"]').input_value()
            s46_modal_still_open = page.evaluate("() => window.__GLOW_DEBUG__.getStats().saveLoadModalOpen")

            # Verify loading "ORIGAMI EXPEDITION" restores player position cleanly
            s46_slot1_id = s46_setup["save1"]["slot"]["id"]
            s46_restore = page.evaluate(
                """(slotId) => {
                    const d = window.__GLOW_DEBUG__;
                    const ok = d.loadSaveSlot(slotId);
                    const st = d.getStats();
                    return { ok, playerPos: st.playerPos, integrity: st.integrity, quanta: st.quantaBalance };
                }""",
                s46_slot1_id,
            )
            s46_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "46_save_load_normal",
                    "png": inspect_png(s46_path),
                    "stats": s46_stats,
                    "setup": s46_setup,
                    "check": s46_check,
                    "typedValue": s46_typed_value,
                    "modalStillOpenAfterTyping": s46_modal_still_open,
                    "restore": s46_restore,
                }
            )

            # Shot 47: Rogue Ironman Single-Slot Rule & Tablet 1024x768 Save/Load Modal Verification
            page.set_viewport_size({"width": 1024, "height": 768})
            s47_flow = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.startMode('rogue', { fresh: true });
                    d.teleportTo(18, -32, 0.25);
                    const autoRes = d.triggerAutosave();
                    const afterAuto = d.getSaveState();
                    const manualRes = d.saveNamedGame('IRONMAN CITADEL');
                    const afterManual = d.getSaveState();
                    d.openSaveLoadModal('rogue');
                    return { autoRes, afterAuto, manualRes, afterManual };
                }"""
            )
            s47_path = OUT_DIR / "47_save_load_rogue_ironman.png"
            capture_png(cdp, page, s47_path)
            s47_tablet_layout = page.evaluate(
                """() => {
                    const panel = document.querySelector('[data-ref="saveLoadModal"] .gvec-sl-panel');
                    const r = panel ? panel.getBoundingClientRect() : null;
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        panel: r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null,
                    };
                }"""
            )
            # Return to Title without resuming play -> Rogue manual save MUST stay intact (not overwritten by autosave!)
            s47_title_check = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.closeSaveLoadModal();
                    d.returnToTitle();
                    const badge = document.querySelector('[data-ref="rogueResumeBadge"]');
                    const countEl = document.querySelector('[data-ref="modeSavesCount"]');
                    const saveState = d.getSaveState();
                    return {
                        rogueBadgeText: badge ? (badge.textContent || '').trim() : '',
                        savesCountText: countEl ? (countEl.textContent || '').trim() : '',
                        rogueSlot: saveState.rogueSlot,
                        hasRogueAutosave: saveState.hasRogueAutosave,
                    };
                }"""
            )
            page.set_viewport_size({"width": 1280, "height": 720})
            page.evaluate("() => window.__GLOW_DEBUG__.clearAllSaves()")
            s47_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "47_save_load_rogue_ironman",
                    "png": inspect_png(s47_path, expected_size=(1024, 768)),
                    "stats": s47_stats,
                    "flow": s47_flow,
                    "tabletLayout": s47_tablet_layout,
                    "titleCheck": s47_title_check,
                }
            )

            # Shot 48: v0.026 Combat Escalation — HEAT 4 · APEX HUNT with frontal-shielded Aegis Bastion,
            # airborne banking Interceptor, and laser-telegraphing Null-Reaper, plus zero-overlap Heat Pill check
            s48_setup = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setSettingsOpen(false);
                    d.setTelemetryVisible(false);
                    d.startMode('sandbox');
                    d.setAiPilotCount(0);
                    d.morphForm('cycle', true);
                    d.teleportTo(-480, -480, 0);
                    d.setZoom(0.76);
                    const heat = d.setGridHeat(92);
                    const bastion = d.spawnHostileArchetype('aegis_bastion', -10, -26, 'architects');
                    const interceptor = d.spawnHostileArchetype('interceptor', 11, -30, 'reclaimers');
                    const reaper = d.spawnHostileArchetype('null_reaper', 1, -38, 'weavers');
                    const actorStats = d.getActorStats();
                    const perks = d.getAlliedPerks();
                    const ribbonStats = d.getLightRibbonTrapStats();
                    const pillEl = document.querySelector('[data-ref="gridHeatPill"]');
                    const statusEl = document.querySelector('.glow-hud-status');
                    const factionsEl = document.querySelector('[data-ref="factionsPanel"]');
                    const factionsHiddenInStandard = Boolean(factionsEl && getComputedStyle(factionsEl).display === 'none');
                    d.setHudPreset('tactical');
                    const pillStyle = pillEl ? getComputedStyle(pillEl) : null;
                    const pillRect = pillEl ? pillEl.getBoundingClientRect() : null;
                    const statusRect = statusEl ? statusEl.getBoundingClientRect() : null;
                    const factionsRect = factionsEl ? factionsEl.getBoundingClientRect() : null;
                    return {
                        heat,
                        bastion,
                        interceptor,
                        reaper,
                        actorStats,
                        perks,
                        ribbonStats,
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        factionsHiddenInStandard,
                        pillVisible: Boolean(pillStyle && pillStyle.display !== 'none'),
                        pillText: pillEl ? (pillEl.textContent || '').trim() : '',
                        pillRect: pillRect ? { left: pillRect.left, right: pillRect.right, top: pillRect.top, bottom: pillRect.bottom } : null,
                        statusRect: statusRect ? { left: statusRect.left, right: statusRect.right, top: statusRect.top, bottom: statusRect.bottom } : null,
                        factionsRect: factionsRect ? { left: factionsRect.left, right: factionsRect.right, top: factionsRect.top, bottom: factionsRect.bottom } : null,
                    };
                }"""
            )
            wait_frames(page, 1)
            s48_path = OUT_DIR / "48_combat_escalation_archetypes.png"
            capture_png(cdp, page, s48_path)
            s48_tablet_check = page.evaluate(
                """() => {
                    const pillEl = document.querySelector('[data-ref="gridHeatPill"]');
                    const statusEl = document.querySelector('.glow-hud-status');
                    const factionsEl = document.querySelector('[data-ref="factionsPanel"]');
                    return {
                        hasEls: Boolean(pillEl && statusEl && factionsEl),
                    };
                }"""
            )
            page.set_viewport_size({"width": 1024, "height": 768})
            s48_tablet_layout = page.evaluate(
                """() => {
                    const pillEl = document.querySelector('[data-ref="gridHeatPill"]');
                    const statusEl = document.querySelector('.glow-hud-status');
                    const factionsEl = document.querySelector('[data-ref="factionsPanel"]');
                    const pillRect = pillEl ? pillEl.getBoundingClientRect() : null;
                    const statusRect = statusEl ? statusEl.getBoundingClientRect() : null;
                    const factionsRect = factionsEl ? factionsEl.getBoundingClientRect() : null;
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        pillRect: pillRect ? { left: pillRect.left, right: pillRect.right, top: pillRect.top, bottom: pillRect.bottom } : null,
                        statusRect: statusRect ? { left: statusRect.left, right: statusRect.right, top: statusRect.top, bottom: statusRect.bottom } : null,
                        factionsRect: factionsRect ? { left: factionsRect.left, right: factionsRect.right, top: factionsRect.top, bottom: factionsRect.bottom } : null,
                    };
                }"""
            )
            page.set_viewport_size({"width": 1280, "height": 720})
            s48_calm_check = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setHudPreset('standard');
                    const calm = d.setGridHeat(0);
                    const pillEl = document.querySelector('[data-ref="gridHeatPill"]');
                    const pillStyle = pillEl ? getComputedStyle(pillEl) : null;
                    return {
                        calm,
                        pillVisibleAtZero: Boolean(pillStyle && pillStyle.display !== 'none'),
                    };
                }"""
            )
            s48_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "48_combat_escalation_archetypes",
                    "png": inspect_png(s48_path),
                    "stats": s48_stats,
                    "setup": s48_setup,
                    "tabletCheck": s48_tablet_check,
                    "tabletLayout": s48_tablet_layout,
                    "calmCheck": s48_calm_check,
                }
            )

            # Shot 49: Sovereign Citadel Core Raid (Halo Ring Sovereign + 3 Shield Pylons + Boss Bar + Overdrive Surge + Pylon +75 Q reward)
            s49_setup = page.evaluate("() => window.__GLOW_DEBUG__.stageSovereignRaid('halo_sovereign')")
            s49_path = OUT_DIR / "49_sovereign_core_raid.png"
            capture_png(cdp, page, s49_path)
            s49_layout = page.evaluate(
                """() => {
                    const rect = (sel) => {
                        const el = document.querySelector(sel);
                        if (!el) return null;
                        const r = el.getBoundingClientRect();
                        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
                    };
                    const bossEl = document.querySelector('[data-ref="sovereignBossBar"]');
                    const bossStyle = bossEl ? getComputedStyle(bossEl) : null;
                    const overdriveBtn = document.querySelector('[data-ref="overdriveBtn"]');
                    const repairBtn = document.querySelector('[data-ref="repairBtn"]');
                    const coresPill = document.querySelector('[data-ref="campaignCoresPill"]');
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        bossVisible: Boolean(bossEl && !bossEl.classList.contains('hidden') && bossStyle && bossStyle.display !== 'none'),
                        bossRect: rect('[data-ref="sovereignBossBar"]'),
                        bossText: bossEl ? (bossEl.textContent || '').trim() : '',
                        biomeRect: rect('.glow-hud-biome'),
                        statusRect: rect('.glow-hud-status'),
                        overdriveBtnActive: Boolean(overdriveBtn && overdriveBtn.classList.contains('active')),
                        repairPresent: Boolean(repairBtn),
                        coresPillText: coresPill ? (coresPill.textContent || '').trim() : '',
                        coresPillRect: rect('[data-ref="campaignCoresPill"]'),
                    };
                }"""
            )
            page.set_viewport_size({"width": 1024, "height": 768})
            s49_tablet_layout = page.evaluate(
                """() => {
                    const rect = (sel) => {
                        const el = document.querySelector(sel);
                        if (!el) return null;
                        const r = el.getBoundingClientRect();
                        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
                    };
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        bossRect: rect('[data-ref="sovereignBossBar"]'),
                        biomeRect: rect('.glow-hud-biome'),
                        statusRect: rect('.glow-hud-status'),
                        dockRect: rect('[data-ref="boostDock"]'),
                    };
                }"""
            )
            page.set_viewport_size({"width": 1280, "height": 720})
            s49_pylon_test = page.evaluate(
                """(pylonId) => {
                    const d = window.__GLOW_DEBUG__;
                    const quantaBefore = d.getStats().quantaBalance;
                    const dmgRes = d.damageSovereignTarget(pylonId, 200, false);
                    const quantaAfter = d.getStats().quantaBalance;
                    const sovState = d.getSovereignState();
                    return {
                        pylonId,
                        quantaBefore,
                        quantaAfter,
                        quantaDelta: quantaAfter - quantaBefore,
                        dmgRes,
                        remainingPylons: sovState.activeRaid ? sovState.activeRaid.activePylons : null,
                    };
                }""",
                s49_setup["pylonIds"][0],
            )
            final_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "49_sovereign_core_raid",
                    "png": inspect_png(s49_path),
                    "stats": final_stats,
                    "setup": s49_setup,
                    "layout": s49_layout,
                    "tabletLayout": s49_tablet_layout,
                    "pylonTest": s49_pylon_test,
                }
            )

            # Shot 50: v0.032 Central Neutral Nexus Sanctuary + White-Silver Peacekeepers + Fortified Border Checkpoints
            s50_setup = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setSettingsOpen(false);
                    d.setTelemetryVisible(false);
                    d.startMode('sandbox');
                    d.setAiPilotCount(0);
                    d.morphForm('cycle', true);
                    d.teleportTo(86, 86, 0.785);
                    d.setZoom(0.86);
                    d.setForwardSpeed(0);
                    return { ok: true };
                }"""
            )
            wait_frames(page, 6)
            s50_path = OUT_DIR / "50_neutral_nexus_and_border.png"
            capture_png(cdp, page, s50_path)
            s50_probe = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    const biomeEl = document.querySelector('.glow-hud-biome');
                    const biomeRect = biomeEl ? biomeEl.getBoundingClientRect() : null;
                    return {
                        actorStats: d.getActorStats(),
                        biomeText: biomeEl ? (biomeEl.textContent || '').trim() : '',
                        biomeRect: biomeRect ? { left: biomeRect.left, right: biomeRect.right, top: biomeRect.top, bottom: biomeRect.bottom } : null,
                        vw: window.innerWidth,
                    };
                }"""
            )
            s50_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "50_neutral_nexus_and_border",
                    "png": inspect_png(s50_path),
                    "stats": s50_stats,
                    "setup": s50_setup,
                    "probe": s50_probe,
                }
            )

            # Shot 51: In-Game Interactive 3D Vehicle Hangar — Showcase Mode (Reclaimers Foundry Dreadnought)
            s51_setup = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.openVehicleHangar({ factionId: 'reclaimers', slotFormId: 'siege_monolith', mode: 'showcase' });
                    return {
                        open: d.isVehicleHangarOpen(),
                        state: d.getVehicleHangarState(),
                    };
                }"""
            )
            wait_frames(page, 2)
            s51_path = OUT_DIR / "51_vehicle_hangar_showcase.png"
            capture_png(cdp, page, s51_path)
            s51_probe = page.evaluate(
                """() => {
                    const panel = document.querySelector('[data-ref="hangarPanel"]');
                    const canvas = document.querySelector('[data-ref="hangarCanvas"]');
                    const closeBtn = document.querySelector('[data-ref="vehicleHangarModal"] [data-action="close"]');
                    const recoilBtn = document.querySelector('[data-ref="btnRecoil"]');
                    const pr = panel ? panel.getBoundingClientRect() : null;
                    const cr = canvas ? canvas.getBoundingClientRect() : null;
                    const br = closeBtn ? closeBtn.getBoundingClientRect() : null;
                    let canvasNonBlank = false;
                    let canvasDistinct = 0;
                    if (canvas && canvas.width > 0 && canvas.height > 0) {
                        const tmp = document.createElement('canvas');
                        tmp.width = 64;
                        tmp.height = 36;
                        const c2d = tmp.getContext('2d');
                        if (c2d) {
                            c2d.drawImage(canvas, 0, 0, 64, 36);
                            const img = c2d.getImageData(0, 0, 64, 36).data;
                            const vals = new Set();
                            let minC = 255;
                            let maxC = 0;
                            for (let i = 0; i < img.length; i += 16) {
                                const r = img[i], g = img[i + 1], b = img[i + 2];
                                vals.add(r); vals.add(g); vals.add(b);
                                minC = Math.min(minC, r, g, b);
                                maxC = Math.max(maxC, r, g, b);
                            }
                            canvasDistinct = vals.size;
                            canvasNonBlank = (maxC - minC) >= 24 && vals.size >= 8;
                        }
                    }
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        panel: pr ? { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom, width: pr.width, height: pr.height } : null,
                        canvasRect: cr ? { width: cr.width, height: cr.height } : null,
                        closeInBounds: Boolean(br && pr && br.right <= pr.right + 1 && br.top >= pr.top - 1),
                        recoilVisible: Boolean(recoilBtn && !recoilBtn.classList.contains('gvec-vh-hidden')),
                        canvasNonBlank,
                        canvasDistinct,
                    };
                }"""
            )
            page.set_viewport_size({"width": 1024, "height": 768})
            wait_frames(page, 1)
            s51_tablet = page.evaluate(
                """() => {
                    const panel = document.querySelector('[data-ref="hangarPanel"]');
                    const closeBtn = document.querySelector('[data-ref="vehicleHangarModal"] [data-action="close"]');
                    const pr = panel ? panel.getBoundingClientRect() : null;
                    const br = closeBtn ? closeBtn.getBoundingClientRect() : null;
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        panel: pr ? { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom } : null,
                        closeInBounds: Boolean(br && pr && br.right <= pr.right + 1 && br.top >= pr.top - 1),
                    };
                }"""
            )
            page.set_viewport_size({"width": 1280, "height": 720})
            s51_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "51_vehicle_hangar_showcase",
                    "png": inspect_png(s51_path),
                    "stats": s51_stats,
                    "setup": s51_setup,
                    "probe": s51_probe,
                    "tablet": s51_tablet,
                }
            )

            # Shot 52: In-Game Interactive 3D Vehicle Hangar — Compare 4 Factions Mode (2x2 Scissor Turntable)
            s52_setup = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.openVehicleHangar({ slotFormId: 'delta_wing', mode: 'compare' });
                    return {
                        open: d.isVehicleHangarOpen(),
                        state: d.getVehicleHangarState(),
                    };
                }"""
            )
            wait_frames(page, 2)
            s52_path = OUT_DIR / "52_vehicle_hangar_compare.png"
            capture_png(cdp, page, s52_path)
            s52_probe = page.evaluate(
                """() => {
                    const panel = document.querySelector('[data-ref="hangarPanel"]');
                    const quads = document.querySelectorAll('[data-ref="compareHud"] .gvec-vh-quad').length;
                    const rows = document.querySelectorAll('[data-ref="compareTableBody"] tr').length;
                    const pr = panel ? panel.getBoundingClientRect() : null;
                    const d = window.__GLOW_DEBUG__;
                    d.closeVehicleHangar();
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        panel: pr ? { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom } : null,
                        quadCount: quads,
                        rowCount: rows,
                        closedAfter: !d.isVehicleHangarOpen(),
                    };
                }"""
            )
            s52_after_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "52_vehicle_hangar_compare",
                    "png": inspect_png(s52_path),
                    "stats": s52_after_stats,
                    "setup": s52_setup,
                    "probe": s52_probe,
                }
            )

            # Shot 53: Unmistakable Luminous World Perimeter Energy Barrier (v0.038)
            # Position player ~55m south of the North ±1600m perimeter on the unobstructed N-S arterial
            # corridor angled slightly along the barrier so the towering 5-tier energy curtain,
            # eye-level chevron warning lattice, white-hot laser rails, Rim Beacon stanchions,
            # grounded emitter sill, and localized proximity deflection ripple all frame cleanly!
            s53_setup = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.teleportTo(0, -1545, 0.34);
                    return {
                        barrier: d.getPerimeterBarrierState(),
                    };
                }"""
            )
            wait_frames(page, 6)
            s53_path = OUT_DIR / "53_perimeter_energy_barrier.png"
            capture_png(cdp, page, s53_path)
            s53_barrier = page.evaluate("() => window.__GLOW_DEBUG__.getPerimeterBarrierState()")
            s53_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "53_perimeter_energy_barrier",
                    "png": inspect_png(s53_path),
                    "stats": s53_stats,
                    "setup": s53_setup,
                    "barrier": s53_barrier,
                }
            )

            # Shot 54: Glow v0.043 — Competitive Capture the Flag Arena (shrunk ±600m crimson barrier,
            # translucent 65m AGL Overhead Energy Ceiling, glowing CTF Flag Stand & Beacon,
            # Heavy Flag Carrier -40% speed / 30m cap banner, CTF HUD, 4 Neutral Wardens, 0 faction NPCs)
            s54_demo = page.evaluate("() => window.__GLOW_DEBUG__.stageCompetitiveCtfDemo()")
            wait_frames(page, 6)
            s54_path = OUT_DIR / "54_competitive_ctf_arena.png"
            capture_png(cdp, page, s54_path)
            s54_layout = page.evaluate(
                """() => {
                    const rect = (sel) => {
                        const el = document.querySelector(sel);
                        if (!el) return null;
                        const cs = getComputedStyle(el);
                        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) <= 0.01) {
                            return null;
                        }
                        const r = el.getBoundingClientRect();
                        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, text: (el.textContent || '').trim() };
                    };
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        matchHud: rect('[data-ref="matchHud"]'),
                        carrierBanner: rect('[data-ref="matchStatusBanner"]'),
                        onboardingGuide: rect('[data-ref="onboardingGuide"]'),
                        factionsPanel: rect('[data-ref="factionsPanel"]'),
                        campaignCoresPill: rect('[data-ref="campaignCoresPill"]'),
                        biomeBanner: rect('[data-ref="biomeBanner"]'),
                    };
                }"""
            )
            final_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            shot_reports.append(
                {
                    "shot": "54_competitive_ctf_arena",
                    "png": inspect_png(s54_path),
                    "stats": final_stats,
                    "demo": s54_demo,
                    "layout": s54_layout,
                }
            )

            context.close()

            # Shot 55: Glow v0.052 — Portrait Tablet (768x1024) with real `has_touch=True` auto-detection,
            # zero-overlap 2-tier bottom controls, HUD Density MINIMAL MENU safety hatch, and World Map touch pan/pinch
            touch_ctx = browser.new_context(
                viewport={"width": 768, "height": 1024},
                device_scale_factor=1,
                has_touch=True,
            )
            touch_page = touch_ctx.new_page()
            touch_page.add_init_script(
                """(() => {
                    const origRaf = window.requestAnimationFrame.bind(window);
                    const origCancel = window.cancelAnimationFrame.bind(window);
                    let nextHandle = 1;
                    const queued = new Map();
                    const liveRafs = new Map();
                    window.__GLOW_STEP_MODE__ = false;
                    window.requestAnimationFrame = (cb) => {
                        const handle = nextHandle++;
                        if (window.__GLOW_STEP_MODE__) {
                            queued.set(handle, cb);
                            return handle;
                        }
                        const rid = origRaf((ts) => {
                            liveRafs.delete(handle);
                            cb(ts);
                        });
                        liveRafs.set(handle, rid);
                        return handle;
                    };
                    window.cancelAnimationFrame = (handle) => {
                        queued.delete(handle);
                        const rid = liveRafs.get(handle);
                        if (rid !== undefined) {
                            origCancel(rid);
                            liveRafs.delete(handle);
                        }
                    };
                    window.__GLOW_STEP_FRAME__ = () =>
                        new Promise((resolve) => {
                            origRaf((ts) => {
                                const batch = Array.from(queued.entries());
                                queued.clear();
                                for (const [, cb] of batch) {
                                    cb(ts);
                                }
                                resolve(true);
                            });
                        });
                })();"""
            )
            touch_cdp = touch_ctx.new_cdp_session(touch_page)
            touch_page.on("console", on_console)
            touch_page.on("pageerror", lambda err: page_errors.append(str(err)))
            touch_page.route(
                "https://fonts.googleapis.com/**",
                lambda route: route.fulfill(status=200, content_type="text/css", body=""),
            )
            touch_page.route(
                "https://fonts.gstatic.com/**",
                lambda route: route.fulfill(status=200, content_type="font/woff2", body=b""),
            )
            touch_page.goto(PREVIEW_URL, wait_until="domcontentloaded", timeout=30_000)
            touch_page.wait_for_function(
                "() => Boolean(window.__GLOW_DEBUG__ && window.__GLOW_DEBUG__.getStats().bootReady)",
                timeout=30_000,
            )
            touch_page.evaluate("() => { window.__GLOW_STEP_MODE__ = true; }")
            touch_page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.startMode('sandbox');
                    d.setFieldGuideOpen(false);
                    d.setTelemetryVisible(false);
                    d.morphForm('hover_prism', true);
                    d.teleportTo(0, 36, 0);
                    d.setZoom(0.76);
                    d.setForwardSpeed(0);
                }"""
            )
            wait_frames(touch_page, 4)
            s55_path = OUT_DIR / "55_tablet_portrait_touch.png"
            capture_png(touch_cdp, touch_page, s55_path)
            s55_stats = touch_page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            s55_layout = touch_page.evaluate(
                """() => {
                    const rect = (sel) => {
                        const el = document.querySelector(sel);
                        if (!el) return null;
                        const cs = getComputedStyle(el);
                        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) <= 0.01) {
                            return null;
                        }
                        const r = el.getBoundingClientRect();
                        if (r.width <= 0 || r.height <= 0) return null;
                        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
                    };
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        touchActiveBodyClass: document.body.classList.contains('glow-touch-active'),
                        leftStick: rect('.glow-touch-stick-zone'),
                        autoRunBtn: rect('[data-ref="autoRunBtn"]'),
                        primaryStack: rect('.glow-touch-primary-stack'),
                        abilityBtn: rect('[data-ref="abilityBtn"]'),
                        upperStack: rect('.glow-touch-upper-stack'),
                        minimap: rect('.glow-minimap-widget'),
                        boostDock: rect('[data-ref="boostDock"]'),
                        formStrip: rect('[data-ref="formStrip"]'),
                        integrityBar: rect('[data-ref="integrityBox"]'),
                        statusWrap: rect('.glow-hud-status-wrap'),
                        topActions: rect('.glow-hud-top-actions'),
                        biomeBanner: rect('[data-ref="biomeBanner"]'),
                        onboarding: rect('[data-ref="onboardingGuide"]'),
                    };
                }"""
            )
            # Verify HUD Density: MINIMAL still keeps >=44x44 MENU button accessible on touch devices
            s55_minimal_menu = touch_page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setHudPreset('minimal');
                    const btn = document.querySelector('[data-ref="settingsBtn"]');
                    const cs = btn ? getComputedStyle(btn) : null;
                    const r = btn ? btn.getBoundingClientRect() : null;
                    const result = {
                        visible: Boolean(btn && cs && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.2),
                        width: r ? r.width : 0,
                        height: r ? r.height : 0,
                    };
                    d.setHudPreset('standard');
                    return result;
                }"""
            )
            # Verify World Map touch PointerEvent 1-finger pan + 2-finger pinch zoom in portrait
            touch_page.evaluate("() => window.__GLOW_DEBUG__.setWorldMapOpen(true)")
            wait_frames(touch_page, 2)
            s55_map_touch = touch_page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    const vp = document.querySelector('[data-ref="viewport"]');
                    if (!vp) return { ok: false };
                    const before = d.getStats();
                    const r = vp.getBoundingClientRect();
                    const cx = r.left + r.width * 0.5;
                    const cy = r.top + r.height * 0.5;
                    const fire = (type, id, x, y) => {
                        vp.dispatchEvent(new PointerEvent(type, {
                            pointerId: id,
                            pointerType: 'touch',
                            button: 0,
                            buttons: type === 'pointerup' ? 0 : 1,
                            clientX: x,
                            clientY: y,
                            bubbles: true,
                            cancelable: true,
                        }));
                    };
                    fire('pointerdown', 1, cx, cy);
                    fire('pointermove', 1, cx - 70, cy - 50);
                    fire('pointerup', 1, cx - 70, cy - 50);
                    const afterPan = d.getStats();
                    fire('pointerdown', 2, cx - 50, cy);
                    fire('pointerdown', 3, cx + 50, cy);
                    fire('pointermove', 3, cx + 130, cy);
                    fire('pointerup', 3, cx + 130, cy);
                    fire('pointerup', 2, cx - 50, cy);
                    const afterPinch = d.getStats();
                    d.setWorldMapOpen(false);
                    return {
                        ok: true,
                        panBefore: before.worldMapPan,
                        panAfter: afterPan.worldMapPan,
                        zoomBefore: before.worldMapZoom,
                        zoomAfter: afterPinch.worldMapZoom,
                    };
                }"""
            )
            shot_reports.append(
                {
                    "shot": "55_tablet_portrait_touch",
                    "png": inspect_png(s55_path, expected_size=(768, 1024)),
                    "stats": s55_stats,
                    "layout": s55_layout,
                    "minimalMenu": s55_minimal_menu,
                    "worldMapTouch": s55_map_touch,
                }
            )

            touch_ctx.close()
            browser.close()

        summary = {
            "consoleErrors": console_errors,
            "pageErrors": page_errors,
            "finalTelemetry": final_stats,
            "screenshots": shot_reports,
        }
        print(json.dumps(summary, indent=2))

        # Hard verification assertions
        assert len(page_errors) == 0, f"Page errors detected: {page_errors}"
        assert len(console_errors) == 0, f"Console errors detected: {console_errors}"
        assert final_stats.get("version") == "0.052", (
            f"Expected version === '0.052', got {final_stats.get('version')}"
        )

        def find_rect_overlaps(layout: dict[str, Any], keys: list[str], tol: float = 1.0) -> list[str]:
            overlaps: list[str] = []
            present = [(k, layout.get(k)) for k in keys if layout.get(k) is not None]
            for i in range(len(present)):
                k1, r1 = present[i]
                for j in range(i + 1, len(present)):
                    k2, r2 = present[j]
                    if (
                        r1["left"] < r2["right"] - tol
                        and r1["right"] > r2["left"] + tol
                        and r1["top"] < r2["bottom"] - tol
                        and r1["bottom"] > r2["top"] + tol
                    ):
                        overlaps.append(f"{k1} <-> {k2}")
            return overlaps
        assert (
            s1_stats.get("activeMusicTrack") == "ares_pulse"
            and s1_stats.get("gameplaySfxMuted") is True
            and s1_stats.get("gameplaySfxBusGain") == 0
            and s1_audio_probe.get("afterMaxMuted") is True
            and s1_audio_probe.get("afterMaxGain") == 0
            and abs(s1_audio_probe.get("afterMaxSfxVol", -1) - 1.0) < 1e-3
            and s1_audio_probe.get("afterRestoreGain") == 0
            and abs(s1_audio_probe.get("afterRestoreSfxVol", -1) - 0.85) < 1e-3
            and s1_stats.get("titleCameraShotId") == "spawn_peaks"
            and s1_stats.get("boostDockVisible") is False
            and abs(s1_stats.get("musicVolume", -1) - 0.75) < 1e-3
            and abs(s1_stats.get("sfxVolume", -1) - 0.85) < 1e-3
            and "LIVE GRID FEED" in s1_feed.get("caption", "")
            and s1_feed.get("hasNextBtn") is True
            and s1_feed.get("barBottom", 9999) <= s1_feed.get("vh", 0)
            and s1_feed.get("diffPillCount") == 5
            and s1_feed.get("allegiancePillCount") == 4
            and "HARMONIC PACT" in s1_feed.get("diplomacyText", "")
            and s1_feed.get("diplomacyUnclipped") is True
            and s1_feed.get("pillsUnclipped") is True
            and s1_feed.get("cardTop", -1) >= 0
            and s1_feed.get("cardBottom", 9999) <= s1_feed.get("barTop", 0) + 1
            and s1_feed.get("cardScrollOverflow", 999) <= 2
            and s1_tablet_layout.get("diffPillCount") == 5
            and s1_tablet_layout.get("allegiancePillCount") == 4
            and s1_tablet_layout.get("diplomacyUnclipped") is True
            and s1_tablet_layout.get("pillsUnclipped") is True
            and s1_tablet_layout.get("cardTop", -1) >= 0
            and s1_tablet_layout.get("cardBottom", 9999) <= s1_tablet_layout.get("barTop", 0) + 1
            and s1_tablet_layout.get("cardScrollOverflow", 999) <= 2
        ), f"Expected Title Screen audio hygiene, unclipped 5 difficulty + 4 allegiance pills + diplomacy preview at 1280x720 & 1024x768, hidden Boost Dock & LIVE GRID FEED caption in Shot 1: {s1_stats} / {s1_audio_probe} / {s1_feed} / {s1_tablet_layout}"
        assert (
            s2_stats.get("gameplaySfxMuted") is False
            and s2_stats.get("boostDockVisible") is True
            and s2_stats.get("hudPreset") == "standard"
            and len(s2_stats.get("unlockedForms", [])) == 4
            and s2_layout.get("topNavCount") == 4
            and s2_layout.get("hintsVisible") is False
            and s2_layout.get("factionsVisible") is False
            and s2_layout.get("hasFormHint") is False
            and "V0." not in s2_layout.get("statusText", "")
            and "HOMING" not in s2_layout.get("statusText", "")
            and s2_layout.get("formStrip") is not None
            and s2_layout.get("integrityBar") is not None
            and s2_layout["integrityBar"]["top"] >= s2_layout["formStrip"]["bottom"]
            and s2_layout["integrityBar"]["bottom"] <= s2_layout["vh"]
            and abs(
                (s2_layout["integrityBar"]["left"] + s2_layout["integrityBar"]["right"]) * 0.5
                - s2_layout["vw"] * 0.5
            )
            <= 2.5
            and "/" in s2_layout.get("integrityText", "")
        ), f"Expected active play to unmute gameplay SFX, show calm standard HUD (4-button nav, hidden hints/factions, no dev chrome), unlock 4 forms & center Integrity Bar below Form Strip in Shot 2: {s2_stats} / {s2_layout}"
        assert (
            s44_stats.get("playing") is False
            and s44_stats.get("gameplaySfxMuted") is True
            and s44_stats.get("gameplaySfxBusGain") == 0
            and s44_audio_probe.get("afterMaxMuted") is True
            and s44_audio_probe.get("afterMaxGain") == 0
            and s44_audio_probe.get("afterRestoreGain") == 0
            and s44_stats.get("boostDockVisible") is False
            and s44_stats.get("activeMusicTrack") == "ares_pulse"
            and s44_stats.get("titleCameraShotId") == "halo_ring"
            and s44_shot_id == "halo_ring"
            and "HALO RING" in s44_feed
        ), f"Expected returnToTitle() + setTitleCameraShot(2) Halo Ring cinematic vista & strict gameplaySfxBusGain === 0 in Shot 44: {s44_stats} / {s44_audio_probe} / {s44_feed}"
        assert final_stats.get("registeredShaders") == 4, (
            f"Expected registeredShaders === 4, got {final_stats.get('registeredShaders')}"
        )
        assert final_stats.get("runtimeCompiles") == 0, (
            f"Expected runtimeCompiles === 0, got {final_stats.get('runtimeCompiles')}"
        )
        assert final_stats.get("budgetViolations", 0) == 0, (
            f"Expected budgetViolations === 0, got {final_stats.get('budgetViolations')}"
        )
        assert final_stats.get("activeSectors", 0) >= 15, (
            f"Expected activeSectors >= 15, got {final_stats.get('activeSectors')}"
        )
        assert final_stats.get("activeMegastructures", 0) >= 7, (
            f"Expected activeMegastructures >= 7, got {final_stats.get('activeMegastructures')}"
        )
        assert final_stats.get("drawCalls", 0) > 10, (
            f"Expected real scene drawCalls > 10, got {final_stats.get('drawCalls')}"
        )
        assert final_stats.get("triangles", 0) > 1000, (
            f"Expected real scene triangles > 1000, got {final_stats.get('triangles')}"
        )
        assert s3_stats.get("surfaceType") != "abyss", (
            f"Expected solid ground off-road in Shot 3, got {s3_stats.get('surfaceType')}"
        )
        assert s7_stats.get("destroyedStructures", 0) >= 3, (
            f"Expected destroyedStructures >= 3 in Shot 7, got {s7_stats.get('destroyedStructures')}"
        )
        assert s7_stats.get("activeFallingBodies", 0) >= 1, (
            f"Expected activeFallingBodies >= 1 mid-collapse in Shot 7, got {s7_stats.get('activeFallingBodies')}"
        )
        assert s7_stats.get("activeShards", 0) >= 10, (
            f"Expected activeShards >= 10 mid-collapse in Shot 7, got {s7_stats.get('activeShards')}"
        )
        assert s8_stats.get("actorsHarvesters", 0) >= 1, (
            f"Expected actorsHarvesters >= 1 in Shot 8, got {s8_stats.get('actorsHarvesters')}"
        )
        assert s8_stats.get("actorsBuilders", 0) >= 1, (
            f"Expected actorsBuilders >= 1 in Shot 8, got {s8_stats.get('actorsBuilders')}"
        )
        assert s8_stats.get("actorsEnforcers", 0) >= 1, (
            f"Expected actorsEnforcers >= 1 in Shot 8, got {s8_stats.get('actorsEnforcers')}"
        )
        assert s8_stats.get("activeQuanta", 0) >= 1, (
            f"Expected activeQuanta >= 1 in Shot 8, got {s8_stats.get('activeQuanta')}"
        )
        assert s9_stats.get("changelogOpen") is True and s9_stats.get("settingsOpen") is False, (
            f"Expected What's New modal open exclusively in Shot 9: {s9_stats}"
        )
        assert (
            s10_stats.get("settingsOpen") is True
            and s10_stats.get("changelogOpen") is False
            and s10_stats.get("visiblePoiHudMarkers") == 0
            and s10_layout is not None
            and s10_layout.get("tabCount") == 4
            and s10_layout.get("audioVisibleImmediate") is True
            and s10_layout.get("diffPillCount") == 5
            and s10_layout.get("allegiancePillCount") == 4
            and s10_layout.get("hudPresetPillCount") == 3
            and s10_layout.get("hudPresetPillsValid") is True
            and s10_layout.get("quickAccessCount") == 4
            and s10_layout.get("pillsUnclipped") is True
            and s10_layout.get("poiToggles") == 8
            and s10_layout.get("poiPresets") == 3
            and s10_layout.get("hasMusicSlider") is True
            and s10_layout.get("hasSfxSlider") is True
            and s10_layout.get("changelogHiddenInDom") is True
            and s10_layout.get("settingsVisibleInDom") is True
            and s10_layout.get("top", -1) >= 0
            and s10_layout.get("bottom", 9999) <= s10_layout.get("vh", 0)
            and s10_layout.get("footerBottom", 9999) <= s10_layout.get("bottom", 0)
            and s10_tablet_layout is not None
            and s10_tablet_layout.get("diffPillCount") == 5
            and s10_tablet_layout.get("allegiancePillCount") == 4
            and s10_tablet_layout.get("hudPresetPillCount") == 3
            and s10_tablet_layout.get("hudPresetPillsValid") is True
            and s10_tablet_layout.get("pillsUnclipped") is True
            and s10_tablet_layout.get("top", -1) >= 0
            and s10_tablet_layout.get("bottom", 9999) <= s10_tablet_layout.get("vh", 0)
            and s10_tablet_layout.get("footerBottom", 9999) <= s10_tablet_layout.get("bottom", 0)
        ), f"Expected unclipped Settings modal with 5 difficulty + 4 allegiance pills, Music/FX sliders & 8 POI toggles at 1280x720 & 1024x768 in Shot 10: {s10_stats} / {s10_layout} / {s10_tablet_layout}"
        assert s11_stats.get("liveRelayGates", 0) >= 1 and s11_stats.get("activeDispatches", 0) >= 1, (
            f"Expected active Relay Gate dispatch in Shot 11: {s11_stats}"
        )
        assert s12_stats.get("totalRicochets", 0) >= 1, (
            f"Expected >= 1 Mirror Monolith ricochet in Shot 12: {s12_stats}"
        )
        assert (
            s13_stats.get("worldMapOpen") is True
            and s13_stats.get("settingsOpen") is False
            and s13_stats.get("changelogOpen") is False
            and s13_stats.get("exploredSectors", 0) >= 25
        ), f"Expected Tactical World Map open exclusively with explored sectors in Shot 13: {s13_stats}"
        assert s14_stats.get("surfaceType") == "plate", (
            f"Expected cycle parked on indoor megastructure plate in Shot 14, got {s14_stats.get('surfaceType')}"
        )
        assert s15_collapse.get("blastedColumns", 0) >= 2 and s15_collapse.get("totalCascaded", 0) >= 2, (
            f"Expected indoor multi-support collapse cascade in Shot 15: {s15_collapse}"
        )
        assert (
            s16_stats.get("activeGrandPlans", 0) >= 1
            and s16_stats.get("graftedAdditions", 0) >= 1
            and s16_stats.get("activeDataStreams", 0) >= 3
            and s16_stats.get("ambientSkyBusPackets", 0) >= 20
        ), f"Expected active Grand Plan, cross-faction graft, and data streams in Shot 16: {s16_stats}"
        assert s17_stats.get("surfaceType") == "highway", (
            f"Expected cycle driving onto sky-viaduct highway in Shot 17, got {s17_stats.get('surfaceType')}"
        )
        assert (
            s18_stats.get("surfaceType") == "canyon"
            and s18_stats.get("playerPos", {}).get("y", 0) < -5.0
        ), f"Expected cycle standing on deep valley floor under viaduct in Shot 18: {s18_stats}"
        assert s19_stats.get("activeFormId") == "hover_prism" and s19_beam.get("bounces", 0) >= 1, (
            f"Expected Hover-Prism beam ricochet in Shot 19: {s19_beam} / {s19_stats}"
        )
        assert s20_stats.get("activeFormId") == "delta_wing" and s20_delta.get("altitude", 0) >= 15, (
            f"Expected Delta-Wing banking flight salvo in Shot 20: {s20_delta} / {s20_stats}"
        )
        assert s21_stats.get("activeFormId") == "siege_monolith" and s21_siege.get("activeShockwaves", 0) >= 1, (
            f"Expected Siege Monolith 16m shockwave in Shot 21: {s21_siege} / {s21_stats}"
        )
        assert (
            s22_stats.get("activeRelicShrines", 0) >= 1
            and s22_stats.get("activeBlueprintVaults", 0) >= 1
        ), f"Expected live Relic Shrines & Blueprint Vaults in Shot 22: {s22_stats}"
        assert s23_rift.get("riftAnchorCount", 0) >= 1 and s23_stats.get("activeRiftPlumes", 0) >= 1, (
            f"Expected active Rift Updraft Plumes in Shot 23: {s23_rift} / {s23_stats}"
        )
        assert s24_abyss.get("waveActive") is True and s24_abyss.get("jetActive") is True, (
            f"Expected active Abyss Trampoline wave & Plasma Jet in Shot 24: {s24_abyss}"
        )
        assert (
            s25_bumper.get("elasticBounces", 0) >= 1
            and s25_bumper.get("launchSpeed", 0) >= 75
            and s25_stats.get("activeElasticBumpers", 0) >= 1
        ), f"Expected active Elastic Bumper slingshot launch in Shot 25: {s25_bumper} / {s25_stats}"
        assert (
            s26_tunnel.get("length", 0) >= 140
            and s26_tunnel.get("headroomM", 0) >= 12.0
            and s26_stats.get("activeTunnels", 0) >= 1
        ), f"Expected active Mountain Bore Tunnel interior in Shot 26: {s26_tunnel} / {s26_stats}"
        assert (
            s27_cp.get("kind") == "tilted_halo_ring"
            and s27_cp.get("peakHeight", 0) >= 160
            and s27_stats.get("activeCenterpieces", 0) >= 1
        ), f"Expected colossal Tilted Halo Ring centerpiece vista in Shot 27: {s27_cp} / {s27_stats}"
        assert (
            s28_sync.get("overchargeOk") is True
            and s28_stats.get("activeSignalTitle") is not None
            and s28_stats.get("syncCandidateKind") is not None
            and s28_stats.get("onboardingStep") is not None
            and s28_layout.get("syncPrompt") is not None
            and s28_layout.get("onboarding") is not None
            and s28_layout.get("boostDock") is not None
            and s28_layout.get("formStrip") is not None
            and s28_layout.get("integrityBar") is not None
            and s28_layout["onboarding"]["top"] >= 40
            and s28_layout["onboarding"]["bottom"] <= 110
            and s28_layout["syncPrompt"]["bottom"] <= s28_layout["boostDock"]["top"]
            and s28_layout["boostDock"]["bottom"] <= s28_layout["formStrip"]["top"]
            and s28_layout["formStrip"]["bottom"] <= s28_layout["integrityBar"]["top"]
            and s28_layout["integrityBar"]["bottom"] <= s28_layout["vh"]
        ), f"Expected live [E] Sync, Active Faction Signal, Top-Center Onboarding & zero-overlap bottom stack + Integrity Bar in Shot 28: {s28_sync} / {s28_layout} / {s28_stats}"
        assert (
            s29_stats.get("fieldGuideOpen") is True
            and s29_stats.get("settingsOpen") is False
            and s29_stats.get("worldMapOpen") is False
        ), f"Expected Field Guide modal open exclusively in Shot 29: {s29_stats}"
        s30_overlaps = find_rect_overlaps(
            s30_layout,
            [
                "leftStick",
                "autoRunBtn",
                "primaryStack",
                "upperStack",
                "minimap",
                "boostDock",
                "formStrip",
                "integrityBar",
                "topActions",
                "biomeBanner",
                "onboarding",
            ],
        )
        assert (
            s30_stats.get("touchControlsActive") is True
            and s30_stats.get("activeFormId") == "hover_prism"
            and s30_stats.get("fieldGuideOpen") is False
            and s30_stats.get("boostDockVisible") is True
            and s30_layout.get("boostDock") is not None
            and s30_layout.get("formStrip") is not None
            and s30_layout.get("integrityBar") is not None
            and s30_layout.get("leftStick") is not None
            and s30_layout.get("autoRunBtn") is not None
            and s30_layout["autoRunBtn"]["top"] >= 0
            and s30_layout["autoRunBtn"]["bottom"] <= s30_layout["leftStick"]["top"]
            and s30_layout.get("primaryStack") is not None
            and s30_layout.get("abilityBtn") is not None
            and s30_layout.get("minimap") is not None
            and s30_layout["autoRunBtn"]["height"] >= 44
            and s30_layout["abilityBtn"]["height"] >= 44
            and s30_layout.get("boostDockBoostHidden") is True
            and s30_layout["boostDock"]["bottom"] <= s30_layout["formStrip"]["top"]
            and s30_layout["formStrip"]["bottom"] <= s30_layout["integrityBar"]["top"]
            and s30_layout["integrityBar"]["bottom"] <= s30_layout["vh"]
            and s30_layout["boostDock"]["left"] >= s30_layout["leftStick"]["right"]
            and s30_layout["boostDock"]["right"] <= s30_layout["primaryStack"]["left"]
            and s30_layout["integrityBar"]["left"] >= s30_layout["leftStick"]["right"]
            and s30_layout["integrityBar"]["right"] <= s30_layout["primaryStack"]["left"]
            and len(s30_overlaps) == 0
        ), f"Expected Tablet Touch Controls active in Hover-Prism with zero overlaps in Shot 30 ({s30_overlaps}): {s30_layout} / {s30_stats}"
        assert (
            s31_demo.get("remotePilotCount") == 3
            and s31_demo.get("visibleLabels", 0) >= 3
            and s31_demo.get("mapPilots") == 3
            and s31_stats.get("remotePilotCount") == 3
        ), f"Expected 3 staged remote pilots with visible labels & map chevrons in Shot 31: {s31_demo} / {s31_stats}"
        assert (
            s32_stats.get("multiplayerModalOpen") is True
            and s32_stats.get("settingsOpen") is False
            and s32_stats.get("worldMapOpen") is False
            and s32_stats.get("fieldGuideOpen") is False
            and s32_layout_1280.get("allFourRuleStrips") is True
            and s32_layout_1280.get("rulesDrawerCollapsedByDefault") is True
            and s32_layout_1280.get("rulesDrawerExpandedOnClick") is True
            and len(s32_layout_1280.get("rulesSummaryText", "")) > 8
            and s32_layout_1280.get("hangarFound") is True
            and s32_layout_1280["panelRect"] is not None
            and s32_layout_1280["panelRect"]["top"] >= 0
            and s32_layout_1280["panelRect"]["bottom"] <= s32_layout_1280["vh"] + 2
            and s32_layout_1280["launchRect"] is not None
            and s32_layout_1280["launchRect"]["bottom"] <= s32_layout_1280["vh"] + 2
            and s32_layout_1024["panelRect"] is not None
            and s32_layout_1024["panelRect"]["left"] >= 0
            and s32_layout_1024["panelRect"]["right"] <= s32_layout_1024["vw"] + 2
            and s32_layout_1024["panelRect"]["bottom"] <= s32_layout_1024["vh"] + 2
            and s32_editable_ctx.get("found") is True
            and s32_editable_ctx.get("defaultPrevented") is False
        ), f"Expected 2-Column Coalition War Room modal open with clean 1280x720 & 1024x768 fit and native contextmenu in Shot 32: {s32_stats} / {s32_layout_1280} / {s32_layout_1024} / {s32_editable_ctx}"
        assert (
            s33_demo.get("aiPilotCount") == 4
            and s33_demo.get("aiWingmanCount", 0) >= 1
            and s33_demo.get("visibleLabels", 0) >= 4
            and s33_stats.get("aiPilotCount") == 4
            and s33_stats.get("aiWingmanCount", 0) >= 1
        ), f"Expected 4 staged 4-form AI pilots with Escort Wingman & labels in Shot 33: {s33_demo} / {s33_stats}"
        assert (
            s34_demo.get("matchMode") == "grid_war"
            and s34_demo.get("flippedCheckpoints", 0) >= 2
            and s34_demo.get("harmonicCheckpoints", 0) > s34_demo.get("ironCheckpoints", 0)
            and s34_stats.get("matchMode") == "grid_war"
            and s34_stats.get("checkpointsHeldByCoalition", {}).get("harmonic_pact", 0) == 10
            and s34_stats.get("checkpointsHeldByCoalition", {}).get("iron_concord", 0) == 6
            and isinstance(s34_stats.get("objectiveWaypointLabel"), str)
            and len(s34_stats.get("objectiveWaypointLabel", "")) > 0
        ), f"Expected Coalition Grid War Frontline + shifted Border Checkpoints + 3D waypoint in Shot 34: {s34_demo} / {s34_stats}"
        assert (
            s35_demo.get("matchMode") == "citadel_assault"
            and s35_demo.get("surgeActive") is True
            and s35_stats.get("matchMode") == "citadel_assault"
            and s35_stats.get("nexusSurgeActive") is True
            and s35_stats.get("aiPilotCount") == 6
            and isinstance(s35_stats.get("objectiveWaypointLabel"), str)
            and "NEXUS SURGE" in s35_stats.get("objectiveWaypointLabel", "")
        ), f"Expected Citadel Assault + active Nexus Conduit Surge + 6 balanced AI commanders in Shot 35: {s35_demo} / {s35_stats}"
        assert (
            s36_demo.get("upgradeModalOpen") is True
            and s36_demo.get("quantaBalance", 0) > 0
            and s36_demo.get("drainPerSec", -1) == 0
            and s36_stats.get("upgradeModalOpen") is True
        ), f"Expected [B] Core Subroutines & Overclocks modal open with permanent unlocks & 0 passive drain in Shot 36: {s36_demo} / {s36_stats}"
        assert (
            s37_demo is not None
            and s37_demo.get("mirrorPulseCount", 0) >= 1
            and s37_demo.get("pulseRadius") == 34
            and s37_demo.get("pulseDamage") == 74
            and s37_demo.get("quantaTiers", {}).get("1", 0) >= 1
            and s37_demo.get("quantaTiers", {}).get("2", 0) >= 1
            and s37_demo.get("quantaTiers", {}).get("3", 0) >= 1
        ), f"Expected Mirror Resonance AoE pulse (34m/74dmg) + all 3 Quanta tiers in Shot 37: {s37_demo} / {s37_stats}"
        assert (
            s38_demo.get("mode") == "normal"
            and s38_demo.get("quantaAfterDeath") == 0
            and s38_demo.get("reassembling") is True
            and 0.2 < s38_demo.get("reassemblyProgress", 0) < 0.85
            and s38_stats.get("reassembling") is True
        ), f"Expected Normal mode Base Reassembly active with Quanta stripped to 0 in Shot 38: {s38_demo} / {s38_stats}"
        assert (
            s39_stats.get("fieldGuideOpen") is True
            and s40_stats.get("fieldGuideOpen") is True
        ), f"Expected Animated Field Manual open in Shots 39-40: {s39_stats} / {s40_stats}"
        assert (
            s41_stats.get("matchMode") == "citadel_assault"
            and s41_stats.get("matchBriefingActive") is True
            and s41_stats.get("matchBriefingCountdown") in ("3", "2", "1", "GO!")
            and isinstance(s41_stats.get("objectiveWaypointLabel"), str)
            and len(s41_stats.get("objectiveWaypointLabel", "")) > 0
            and s41_stats.get("aiPilotCount") == 6
        ), f"Expected Live Citadel Assault Mode Briefing + Countdown + 3D Waypoint + 6 AI commanders in Shot 41: {s41_stats}"
        assert (
            s42_demo.get("active") is True
            and s42_demo.get("tier") == "grand"
            and isinstance(s42_demo.get("title"), str)
            and "ZEPHYR KITE UNLOCKED" in s42_demo.get("title", "")
            and s42_demo.get("formId") == "delta_wing"
            and isinstance(s42_demo.get("actionChip"), str)
            and "PRESS [3] TO MORPH NOW" in s42_demo.get("actionChip", "")
            and s42_demo.get("fxActive") is True
            and "delta_wing" in s42_demo.get("highlightedSlots", [])
            and s42_stats.get("celebrationActive") is True
            and s42_stats.get("celebrationFxActive") is True
        ), f"Expected Celebratory Form Unlock Holo-Banner, Form Strip Spotlight & 3D FX in Shot 42: {s42_demo} / {s42_stats}"
        assert (
            s43_stats.get("visiblePoiHudMarkers", 0) >= 2
            and s43_toggle_check.get("before", 0) >= 2
            and s43_toggle_check.get("afterDisable") == 0
            and s43_toggle_check.get("afterRestore", 0) >= 2
        ), f"Expected >= 2 live 3D proximity HUD markers & clean category toggle behavior in Shot 43: {s43_setup} / {s43_toggle_check} / {s43_stats}"
        assert (
            s45_demo.get("boostDockVisible") is True
            and s45_demo.get("boosting") is True
            and "cycle_twin_bolt" in s45_demo.get("activeOverclocks", [])
            and "cycle_hardlight_wake" in s45_demo.get("activeOverclocks", [])
            and s45_demo.get("overdriveActive") is True
            and s45_demo.get("quanta", 0) > 0
            and s45_stats.get("boostDockVisible") is True
            and s45_layout.get("dockHidden") is False
            and s45_layout.get("boostActive") is True
            and s45_layout.get("oc0Active") is True
            and s45_layout.get("oc1Active") is True
            and s45_layout.get("overdriveActive") is True
            and s45_layout.get("repairPresent") is True
            and s45_layout.get("repairRect") is not None
            and s45_layout["repairRect"]["left"] >= 0
            and s45_layout["repairRect"]["right"] <= s45_layout["vw"]
            and s45_layout["repairRect"]["top"] >= 0
            and s45_layout["repairRect"]["bottom"] <= s45_layout["vh"]
            and s45_layout.get("dock") is not None
            and s45_layout.get("formStrip") is not None
            and s45_layout.get("integrityBar") is not None
            and s45_layout["dock"]["bottom"] <= s45_layout["formStrip"]["top"]
            and s45_layout["formStrip"]["bottom"] <= s45_layout["integrityBar"]["top"]
            and s45_layout["integrityBar"]["bottom"] <= s45_layout["vh"]
            and abs(
                (s45_layout["integrityBar"]["left"] + s45_layout["integrityBar"]["right"]) * 0.5
                - s45_layout["vw"] * 0.5
            )
            <= 2.5
        ), f"Expected active glowing Boost Dock (with Overdrive & Repair) stacked cleanly above Form Strip & centered Integrity Bar in Shot 45: {s45_demo} / {s45_layout} / {final_stats}"
        rmb_targets = rmb_capture_check.get("targets", {})
        for sel in (
            "#glow-canvas",
            ".gvec-bdock-pill",
            ".glow-form-slot",
            ".glow-minimap-widget",
            ".gvec-icon-btn",
        ):
            entry = rmb_targets.get(sel, {})
            assert (
                entry.get("found") is True
                and entry.get("contextmenuPrevented") is True
                and entry.get("rmbMousedownPrevented") is True
                and entry.get("mmbMousedownPrevented") is True
                and entry.get("mmbAuxclickPrevented") is True
            ), f"Expected full global right-click/middle-click capture on {sel}: {entry}"
        assert (
            abs(rmb_capture_check.get("yawAfter", 0.0) - rmb_capture_check.get("yawBefore", 0.0)) > 0.05
        ), f"Expected RMB drag started over Boost Dock HUD button to steer vehicle yaw cleanly: {rmb_capture_check}"
        assert (
            s46_setup.get("autoRes", {}).get("ok") is True
            and s46_setup.get("save1", {}).get("ok") is True
            and s46_setup.get("save2", {}).get("ok") is True
            and len(s46_setup.get("saveState", {}).get("normalSlots", [])) == 3
            and s46_check.get("panel") is not None
            and s46_check["panel"]["top"] >= 0
            and s46_check["panel"]["left"] >= 0
            and s46_check["panel"]["bottom"] <= s46_check["vh"]
            and s46_check["panel"]["right"] <= s46_check["vw"]
            and s46_check.get("inputFound") is True
            and s46_check.get("btnFound") is True
            and s46_check.get("inputCtxPrevented") is False
            and s46_check.get("btnCtxPrevented") is True
            and s46_typed_value == "SECTOR ARCHIVE"
            and s46_modal_still_open is True
            and s46_restore.get("ok") is True
            and abs(s46_restore["playerPos"]["x"] - s46_setup["posBefore"]["x"]) < 1.5
            and abs(s46_restore["playerPos"]["z"] - s46_setup["posBefore"]["z"]) < 1.5
        ), f"Expected Normal Save/Load modal (3 slots, unclipped, text input/ctx, 1:1 restore) in Shot 46: {s46_setup} / {s46_check} / {s46_restore}"
        assert (
            s47_flow.get("autoRes", {}).get("ok") is True
            and s47_flow.get("afterAuto", {}).get("hasRogueAutosave") is True
            and s47_flow.get("afterAuto", {}).get("rogueSlot", {}).get("kind") == "autosave"
            and s47_flow.get("manualRes", {}).get("ok") is True
            and s47_flow.get("afterManual", {}).get("hasRogueAutosave") is False
            and s47_flow.get("afterManual", {}).get("rogueSlot", {}).get("kind") == "manual"
            and s47_flow.get("afterManual", {}).get("rogueSlot", {}).get("name") == "IRONMAN CITADEL"
            and s47_tablet_layout.get("panel") is not None
            and s47_tablet_layout["panel"]["top"] >= 0
            and s47_tablet_layout["panel"]["left"] >= 0
            and s47_tablet_layout["panel"]["bottom"] <= s47_tablet_layout["vh"]
            and s47_tablet_layout["panel"]["right"] <= s47_tablet_layout["vw"]
            and "IRONMAN CITADEL" in s47_title_check.get("rogueBadgeText", "")
            and "[MANUAL]" in s47_title_check.get("rogueBadgeText", "")
            and s47_title_check.get("hasRogueAutosave") is False
            and s47_title_check.get("rogueSlot", {}).get("kind") == "manual"
        ), f"Expected Rogue Ironman 1-slot rule (manual prunes autosave, preserved on Return to Title, unclipped at 1024x768) in Shot 47: {s47_flow} / {s47_tablet_layout} / {s47_title_check}"
        assert (
            s48_setup.get("heat", {}).get("tier") == 4
            and "APEX HUNT" in s48_setup.get("heat", {}).get("label", "")
            and s48_setup.get("factionsHiddenInStandard") is True
            and s48_setup.get("pillVisible") is True
            and "HEAT 4" in s48_setup.get("pillText", "")
            and s48_setup.get("pillRect") is not None
            and s48_setup["pillRect"]["top"] >= 0
            and s48_setup["pillRect"]["left"] >= 0
            and s48_setup["pillRect"]["bottom"] <= s48_setup["vh"]
            and s48_setup["pillRect"]["right"] <= s48_setup["vw"]
            and s48_setup["pillRect"]["top"] >= s48_setup["statusRect"]["bottom"] - 1
            and s48_setup["pillRect"]["bottom"] <= s48_setup["factionsRect"]["top"] + 1
            and s48_tablet_layout.get("pillRect") is not None
            and s48_tablet_layout["pillRect"]["top"] >= s48_tablet_layout["statusRect"]["bottom"] - 1
            and s48_tablet_layout["pillRect"]["bottom"] <= s48_tablet_layout["factionsRect"]["top"] + 1
            and s48_setup.get("actorStats", {}).get("aegisBastions", 0) >= 1
            and s48_setup.get("actorStats", {}).get("interceptors", 0) >= 1
            and s48_setup.get("actorStats", {}).get("nullReapers", 0) >= 1
            and isinstance(s48_setup.get("perks", {}).get("perkLabels"), list)
            and isinstance(s48_setup.get("ribbonStats", {}).get("activeSegmentCount"), int)
            and s48_calm_check.get("calm", {}).get("tier") == 0
            and s48_calm_check.get("pillVisibleAtZero") is False
        ), f"Expected Shot 48 HEAT 4 APEX HUNT pill (unclipped, hidden at tier 0) + Aegis Bastion / Interceptor / Null-Reaper: {s48_setup} / {s48_tablet_layout} / {s48_calm_check}"
        assert (
            s49_setup.get("coreId") == "halo_sovereign"
            and s49_setup.get("overdriveActive") is True
            and s49_setup.get("activeRaid") is not None
            and s49_layout.get("bossVisible") is True
            and "HALO RING SOVEREIGN" in s49_layout.get("bossText", "")
            and s49_layout.get("bossRect") is not None
            and s49_layout["bossRect"]["left"] >= 0
            and s49_layout["bossRect"]["right"] <= s49_layout["vw"]
            and s49_layout["bossRect"]["top"] >= (s49_layout["biomeRect"]["bottom"] - 2 if s49_layout.get("biomeRect") else 0)
            and s49_layout["bossRect"]["bottom"] <= s49_layout["vh"]
            and s49_layout.get("overdriveBtnActive") is True
            and s49_layout.get("repairPresent") is True
            and "CORES 0/4" in s49_layout.get("coresPillText", "")
            and s49_layout.get("statusRect") is not None
            and s49_layout.get("biomeRect") is not None
            and s49_layout["statusRect"]["right"] < s49_layout["biomeRect"]["left"] - 4
            and s49_tablet_layout.get("bossRect") is not None
            and s49_tablet_layout["bossRect"]["left"] >= 0
            and s49_tablet_layout["bossRect"]["right"] <= s49_tablet_layout["vw"]
            and s49_tablet_layout["bossRect"]["top"] >= (s49_tablet_layout["biomeRect"]["bottom"] - 2 if s49_tablet_layout.get("biomeRect") else 0)
            and s49_tablet_layout.get("statusRect") is not None
            and s49_tablet_layout.get("biomeRect") is not None
            and s49_tablet_layout["statusRect"]["right"] < s49_tablet_layout["biomeRect"]["left"] - 4
            and s49_pylon_test.get("dmgRes", {}).get("pylonDestroyed") is True
            and s49_pylon_test.get("quantaDelta") == 75
            and s49_pylon_test.get("remainingPylons") == 2
        ), f"Expected Shot 49 Sovereign Core Raid (boss bar unclipped at 1280x720 & 1024x768, Overdrive active, CORES 0/4, pylon kill +75 Q): {s49_setup} / {s49_layout} / {s49_tablet_layout} / {s49_pylon_test}"
        assert (
            s50_probe.get("actorStats", {}).get("peacekeepers") == 4
            and "NEUTRAL NEXUS" in s50_probe.get("biomeText", "")
            and s50_probe.get("biomeRect") is not None
            and s50_probe["biomeRect"]["left"] >= 0
            and s50_probe["biomeRect"]["right"] <= s50_probe["vw"]
        ), f"Expected Shot 50 Central Neutral Nexus banner & 4 white-silver Peacekeepers: {s50_probe}"
        assert (
            s51_setup.get("open") is True
            and s51_setup.get("state", {}).get("webgl2") is True
            and s51_setup.get("state", {}).get("cachedVehicleCount") == 16
            and s51_setup.get("state", {}).get("mode") == "showcase"
            and s51_setup.get("state", {}).get("activeTriCount", 0) > 100
            and s51_stats.get("vehicleHangarOpen") is True
            and s51_probe.get("canvasNonBlank") is True
            and s51_probe.get("recoilVisible") is True
            and s51_probe.get("closeInBounds") is True
            and s51_probe.get("panel") is not None
            and s51_probe["panel"]["left"] >= 0
            and s51_probe["panel"]["right"] <= s51_probe["vw"] + 1
            and s51_probe["panel"]["top"] >= 0
            and s51_probe["panel"]["bottom"] <= s51_probe["vh"] + 1
            and s51_tablet.get("closeInBounds") is True
            and s51_tablet.get("panel") is not None
            and s51_tablet["panel"]["left"] >= 0
            and s51_tablet["panel"]["right"] <= s51_tablet["vw"] + 1
            and s51_tablet["panel"]["top"] >= 0
            and s51_tablet["panel"]["bottom"] <= s51_tablet["vh"] + 1
        ), f"Expected Shot 51 Interactive 3D Vehicle Hangar Showcase (WebGL2, 16 meshes, non-blank canvas, unclipped at 1280x720 & 1024x768): {s51_setup} / {s51_probe} / {s51_tablet}"
        assert (
            s52_setup.get("open") is True
            and s52_setup.get("state", {}).get("mode") == "compare"
            and s52_probe.get("quadCount") == 4
            and s52_probe.get("rowCount") == 4
            and s52_probe.get("closedAfter") is True
            and s52_probe.get("panel") is not None
            and s52_probe["panel"]["left"] >= 0
            and s52_probe["panel"]["right"] <= s52_probe["vw"] + 1
            and s52_probe["panel"]["top"] >= 0
            and s52_probe["panel"]["bottom"] <= s52_probe["vh"] + 1
            and final_stats.get("vehicleHangarOpen") is False
        ), f"Expected Shot 52 3D Vehicle Hangar Compare 4 Factions (4 quadrants, 4 rows, clean close): {s52_setup} / {s52_probe}"
        assert (
            s53_barrier is not None
            and s53_barrier.get("nearestSide") == "north"
            and s53_barrier.get("extent") == 1600
            and s53_barrier.get("minY", 0) <= -20
            and s53_barrier.get("maxY", 0) >= 160
            and s53_barrier.get("visibleSides", 0) >= 1
            and s53_barrier.get("proximity", 0) > 0.5
            and s53_stats.get("registeredShaders") == 4
            and s53_stats.get("runtimeCompiles") == 0
            and s53_stats.get("budgetViolations") == 0
        ), f"Expected Shot 53 World Perimeter Energy Barrier (north ±1600m, full vertical span, active proximity surge, 4 shaders, 0 runtime compiles, 0 budget violations): {s53_barrier} / {s53_stats}"
        assert (
            s54_demo is not None
            and s54_demo.get("mode") == "capture_the_flag"
            and s54_demo.get("arenaHalfExtent") == 600
            and s54_demo.get("overheadCeilingAgl") == 65
            and s54_demo.get("overheadCeilingVisible") is True
            and s54_demo.get("carryingFlag") is True
            and abs(s54_demo.get("flagSpeedMultiplier", 0) - 0.6) < 0.01
            and s54_demo.get("competitiveWardenCount") == 4
            and s54_demo.get("factionNpcCount") == 0
            and s54_layout.get("matchHud") is not None
            and s54_layout["matchHud"]["left"] >= 0
            and s54_layout["matchHud"]["right"] <= s54_layout["vw"] + 1
            and s54_layout.get("carrierBanner") is not None
            and "CARRYING FLAG" in s54_layout["carrierBanner"].get("text", "")
            and s54_layout["carrierBanner"]["top"] >= 0
            and s54_layout["carrierBanner"]["bottom"] <= s54_layout["vh"]
            and (
                s54_layout.get("onboardingGuide") is None
                or s54_layout["carrierBanner"]["top"] >= s54_layout["onboardingGuide"]["bottom"]
            )
            and s54_layout.get("factionsPanel") is None
            and s54_layout.get("campaignCoresPill") is None
            and s54_layout.get("biomeBanner") is not None
            and "CAPTURE THE FLAG" in s54_layout["biomeBanner"].get("text", "")
            and final_stats.get("arenaHalfExtent") == 600
            and final_stats.get("overheadCeilingAgl") == 65
            and final_stats.get("carryingFlag") is True
            and final_stats.get("registeredShaders") == 4
            and final_stats.get("runtimeCompiles") == 0
            and final_stats.get("budgetViolations") == 0
        ), f"Expected Shot 54 Competitive CTF Arena (±600m shrunk barrier, 65m ceiling, flag carrier -40% speed, 4 Neutral Wardens, 0 faction NPCs, CTF HUD & Carrier Banner, suppressed open-world chrome, 4 shaders, 0 compiles): {s54_demo} / {s54_layout} / {final_stats}"
        s55_overlaps = find_rect_overlaps(
            s55_layout,
            [
                "leftStick",
                "autoRunBtn",
                "primaryStack",
                "upperStack",
                "minimap",
                "boostDock",
                "formStrip",
                "integrityBar",
                "statusWrap",
                "topActions",
                "biomeBanner",
                "onboarding",
            ],
        )
        s55_in_bounds = all(
            s55_layout[k]["left"] >= -1
            and s55_layout[k]["right"] <= s55_layout["vw"] + 1
            and s55_layout[k]["top"] >= -1
            and s55_layout[k]["bottom"] <= s55_layout["vh"] + 1
            for k in (
                "leftStick",
                "autoRunBtn",
                "primaryStack",
                "upperStack",
                "minimap",
                "boostDock",
                "formStrip",
                "integrityBar",
                "statusWrap",
                "topActions",
            )
            if s55_layout.get(k) is not None
        )
        assert (
            s55_stats.get("touchControlsActive") is True
            and s55_stats.get("version") == "0.052"
            and s55_stats.get("registeredShaders") == 4
            and s55_stats.get("runtimeCompiles") == 0
            and s55_stats.get("budgetViolations") == 0
            and s55_layout.get("touchActiveBodyClass") is True
            and s55_layout.get("vw") == 768
            and s55_layout.get("vh") == 1024
            and s55_layout.get("leftStick") is not None
            and s55_layout.get("autoRunBtn") is not None
            and s55_layout.get("primaryStack") is not None
            and s55_layout.get("abilityBtn") is not None
            and s55_layout["autoRunBtn"]["height"] >= 44
            and s55_layout["abilityBtn"]["height"] >= 44
            and s55_in_bounds
            and len(s55_overlaps) == 0
            and s55_minimal_menu.get("visible") is True
            and s55_minimal_menu.get("width", 0) >= 44
            and s55_minimal_menu.get("height", 0) >= 44
            and s55_map_touch.get("ok") is True
            and abs(s55_map_touch["panAfter"]["x"] - s55_map_touch["panBefore"]["x"]) > 40
            and s55_map_touch["zoomAfter"] > s55_map_touch["zoomBefore"] * 1.2
        ), f"Expected Shot 55 Portrait Tablet Touch Controls (768x1024, auto touch, zero overlaps={s55_overlaps}, inBounds={s55_in_bounds}, MINIMAL MENU >=44px, World Map touch pan/pinch): {s55_layout} / {s55_minimal_menu} / {s55_map_touch} / {s55_stats}"
        assert len(shot_reports) == 55, f"Expected 55 screenshots, got {len(shot_reports)}"

        print(
            "\nVISUAL VERIFICATION PASSED: 55/55 screenshots captured, 0 errors, v0.052, 4 shaders, "
            "0 runtime compiles, Full Tablet & Touch Usability (1024x768 Landscape + 768x1024 Portrait zero-overlap, "
            "World Map Touch Pan/Pinch, MINIMAL HUD MENU Hatch), Approachable Start Screen, 4-Tab Settings, "
            "3-Tab 3D Vehicle Hangar, Competitive CTF Arena + World Perimeter Barrier verified."
        )
        return 0
    finally:
        try:
            os.killpg(os.getpgid(server.pid), signal.SIGTERM)
        except ProcessLookupError:
            pass
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(os.getpgid(server.pid), signal.SIGKILL)
            except ProcessLookupError:
                pass


if __name__ == "__main__":
    sys.exit(main())
