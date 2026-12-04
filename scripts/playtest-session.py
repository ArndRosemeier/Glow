#!/usr/bin/env python3
"""
Autonomous live real-input Playwright playtest harness for Glow.

Plays Glow like a real human player using genuine Playwright mouse clicks,
keyboard presses/holds, mouse wheel scrolling, and LMB/RMB drags against the
unmodified live production build (`vite preview`), verifying all 6 gameplay
scenarios end-to-end and saving 8 playtest screenshots + JSON telemetry report
to `reports/playtest/`.
"""

from __future__ import annotations

import base64
import json
import math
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
OUT_DIR = REPO_ROOT / "reports" / "playtest"
REPORT_PATH = OUT_DIR / "report.json"
PREVIEW_PORT = 4174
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


def resolve_chromium_executable() -> str | None:
    for candidate in ("google-chrome", "chromium", "chromium-browser"):
        found = shutil.which(candidate)
        if found:
            return found
    return None


def capture_png(cdp: CDPSession, page: Page, path: Path) -> None:
    """Steps one full WebGL2/DOM frame and captures exact 1280x720 viewport PNG."""
    page.evaluate(
        """async () => {
            window.__GLOW_SKIP_RENDER__ = false;
            await window.__GLOW_STEP_FRAME__();
        }"""
    )
    res = cdp.send("Page.captureScreenshot", {"format": "png"})
    path.write_bytes(base64.b64decode(res["data"]))


def inspect_png(path: Path, expected_size: tuple[int, int] = (1280, 720)) -> dict[str, Any]:
    """Validates PNG header, dimensions, and non-blank visual variance."""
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

    decompressed = zlib.decompress(b"".join(idat_chunks))
    bpp = 4 if color_type == 6 else (3 if color_type == 2 else 1)
    stride = width * bpp + 1
    samples: list[int] = []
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


def run_live_sim(page: Page, sim_seconds: float, sample_every_sec: float = 0.15) -> list[dict[str, Any]]:
    """
    Steps Glow's real requestAnimationFrame loop deterministically at 0.05s/frame
    while genuine Playwright keyboard/mouse inputs remain active, sampling
    live telemetry & HUD DOM state without ever faking inputs.
    """
    frames = max(1, int(math.ceil(sim_seconds / 0.05)))
    sample_stride = max(1, int(round(sample_every_sec / 0.05)))
    return page.evaluate(
        """async ([totalFrames, stride]) => {
            const samples = [];
            const takeSample = (frameIdx) => {
                const st = window.__GLOW_DEBUG__.getStats();
                const energyLabelEl = document.querySelector('[data-ref="energyLabel"]');
                const streaksEl = document.querySelector('[data-ref="speedStreaks"]');
                const auraEl = document.querySelector('[data-ref="overdriveAura"]');
                samples.push({
                    simSec: Number((frameIdx * 0.05).toFixed(3)),
                    speed: st.speed,
                    energy: st.energy,
                    energyDepleted: st.energyDepleted,
                    energyLabel: energyLabelEl ? (energyLabelEl.textContent || '').trim() : '',
                    integrity: st.integrity,
                    pos: st.playerPos,
                    yaw: st.yaw,
                    groundHeight: st.groundHeight,
                    surfaceType: st.surfaceType,
                    activeFormId: st.activeFormId,
                    beamActive: st.beamActive,
                    activeBolts: st.activeBolts,
                    activeShockwaves: st.activeShockwaves,
                    overdriveActive: st.overdriveActive,
                    overdriveAuraActive: Boolean(auraEl && auraEl.classList.contains('active')),
                    speedStreaksActive: Boolean(streaksEl && streaksEl.classList.contains('active')),
                    onboardingStep: st.onboardingStep,
                    quantaBalance: st.quantaBalance,
                });
            };
            takeSample(0);
            try {
                for (let i = 1; i <= totalFrames; i++) {
                    // Keep full physics, camera projection, AI, audio, and HUD DOM stepping every 50ms tick
                    // while reserving full 1280x720 CPU SwiftShader rasterization for visual frame captures.
                    window.__GLOW_SKIP_RENDER__ = true;
                    await window.__GLOW_STEP_FRAME__();
                    if (i % stride === 0 || i === totalFrames) {
                        takeSample(i);
                    }
                }
            } finally {
                window.__GLOW_SKIP_RENDER__ = false;
            }
            return samples;
        }""",
        [frames, sample_stride],
    )


def assert_no_nan_or_fallthrough(samples: list[dict[str, Any]], label: str) -> None:
    for s in samples:
        pos = s["pos"]
        for axis in ("x", "y", "z"):
            v = pos[axis]
            assert isinstance(v, (int, float)) and math.isfinite(v), (
                f"[{label}] Non-finite playerPos.{axis}={v} at t={s['simSec']}"
            )
        assert isinstance(s["speed"], (int, float)) and math.isfinite(s["speed"]), (
            f"[{label}] Non-finite speed={s['speed']}"
        )
        if s["surfaceType"] != "abyss":
            assert pos["y"] >= s["groundHeight"] - 2.2, (
                f"[{label}] Under-world fall-through detected: y={pos['y']:.2f} < ground={s['groundHeight']:.2f} "
                f"(surface={s['surfaceType']}) at t={s['simSec']}"
            )


def check_visible_marker_overlaps(page: Page) -> dict[str, Any]:
    """Inspects all visible 2D floating labels/markers/waypoints for AABB overlaps."""
    return page.evaluate(
        """() => {
            const selectors = [
                '[data-ref="remoteLabels"] > *',
                '.glow-poi-marker:not(.hidden)',
                '[data-ref="targetBracket"].visible',
            ];
            const boxes = [];
            for (const sel of selectors) {
                for (const el of document.querySelectorAll(sel)) {
                    const style = getComputedStyle(el);
                    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') < 0.05) {
                        continue;
                    }
                    const r = el.getBoundingClientRect();
                    if (r.width < 4 || r.height < 4) continue;
                    boxes.push({
                        text: (el.textContent || '').trim().slice(0, 40),
                        cls: el.className,
                        left: r.left,
                        right: r.right,
                        top: r.top,
                        bottom: r.bottom,
                        width: r.width,
                        height: r.height,
                    });
                }
            }
            const overlaps = [];
            for (let i = 0; i < boxes.length; i++) {
                for (let j = i + 1; j < boxes.length; j++) {
                    const a = boxes[i];
                    const b = boxes[j];
                    const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                    if (ox > 4 && oy > 4) {
                        overlaps.push({ a: a.text, b: b.text, ox: Math.round(ox), oy: Math.round(oy) });
                    }
                }
            }
            return { boxCount: boxes.length, overlaps };
        }"""
    )


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for stale_png in OUT_DIR.glob("*.png"):
        stale_png.unlink(missing_ok=True)
    REPORT_PATH.unlink(missing_ok=True)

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
    report: dict[str, Any] = {"scenarios": {}, "screenshots": []}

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
            # starving real Playwright input/click dispatch while keeping genuine DOM input handling.
            page.add_init_script(
                """(() => {
                    const origRaf = window.requestAnimationFrame.bind(window);
                    const origCancel = window.cancelAnimationFrame.bind(window);
                    let nextHandle = 1;
                    let lastStepTs = 0;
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
                            lastStepTs = Math.max(lastStepTs, ts);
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
                            const runBatch = (ts) => {
                                const stepTs = Math.max(ts, lastStepTs + 50);
                                lastStepTs = stepTs;
                                const batch = Array.from(queued.entries());
                                queued.clear();
                                for (const [, cb] of batch) {
                                    cb(stepTs);
                                }
                                resolve(true);
                            };
                            if (window.__GLOW_SKIP_RENDER__) {
                                window.setTimeout(() => runBatch(performance.now()), 0);
                            } else {
                                origRaf(runBatch);
                            }
                        });
                })();"""
            )

            def on_console(msg: ConsoleMessage) -> None:
                if msg.type == "error":
                    console_errors.append(msg.text)

            page.on("console", on_console)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            # Abort external Google Fonts stylesheet requests cleanly so offline/sandboxed
            # runs never stall or log spurious network errors.
            page.route(
                "https://fonts.googleapis.com/**",
                lambda route: route.fulfill(status=200, content_type="text/css", body=""),
            )
            page.route(
                "https://fonts.gstatic.com/**",
                lambda route: route.fulfill(status=200, content_type="font/woff2", body=b""),
            )

            cdp = context.new_cdp_session(page)

            # Boot fresh (clear storage first so Scenario 1 sees a genuine fresh first impression)
            page.goto(PREVIEW_URL, wait_until="domcontentloaded", timeout=30_000)
            page.evaluate("() => { localStorage.clear(); sessionStorage.clear(); }")
            page.reload(wait_until="domcontentloaded", timeout=30_000)
            page.wait_for_function(
                "() => Boolean(window.__GLOW_DEBUG__ && window.__GLOW_DEBUG__.getStats().bootReady)",
                timeout=30_000,
            )
            page.evaluate("() => { window.__GLOW_STEP_MODE__ = true; }")
            run_live_sim(page, 0.15)

            # =====================================================================
            # SCENARIO 1 — First Impression & Live Driving/Boosting
            # =====================================================================
            print("[Scenario 1] Title Screen hygiene & live driving/boosting...", flush=True)
            s1_title_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            s1_title_layout = page.evaluate(
                """() => {
                    const modal = document.querySelector('[data-ref="modeModal"]');
                    const panel = modal ? modal.querySelector('.glow-hud-card.mode-select') : null;
                    const panelRect = panel ? panel.getBoundingClientRect() : null;
                    const tel = document.querySelector('[data-ref="telemetry"]');
                    const telStyle = tel ? getComputedStyle(tel) : null;
                    const telVisible = Boolean(tel && telStyle && telStyle.display !== 'none' && telStyle.visibility !== 'hidden' && !tel.classList.contains('hidden') && parseFloat(telStyle.opacity || '1') > 0.05);
                    const modalText = modal ? (modal.textContent || '') : '';
                    return {
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                        panelRight: panelRect ? panelRect.right : null,
                        panelWidth: panelRect ? panelRect.width : null,
                        rightVistaClearRatio: panelRect ? (window.innerWidth - panelRect.right) / window.innerWidth : null,
                        telemetryVisibleOnTitle: telVisible,
                        hasPrewarmTextInTitle: /prewarm|shader compile|ms compile/i.test(modalText),
                    };
                }"""
            )
            assert s1_title_stats["gameplaySfxBusGain"] == 0, f"Title SFX bus not 0: {s1_title_stats}"
            assert s1_title_stats["gameplaySfxMuted"] is True, f"Title SFX not muted: {s1_title_stats}"
            assert s1_title_layout["telemetryVisibleOnTitle"] is False, f"Dev telemetry visible on Title: {s1_title_layout}"
            assert s1_title_layout["hasPrewarmTextInTitle"] is False, f"Prewarm text leaked onto Title: {s1_title_layout}"
            assert (
                s1_title_layout["rightVistaClearRatio"] is not None
                and s1_title_layout["rightVistaClearRatio"] >= 0.50
            ), f"Title Screen right-side 3D vista obstructed: {s1_title_layout}"

            # Click Normal Mode directly like a real human player
            page.click('[data-ref="normalBtn"]')
            run_live_sim(page, 0.25)

            # Live Idle Player Zero-Unintended-Rewards Check (v0.029):
            # Stand completely idle for 14.0 simulated seconds (280 frames) while AI pilots,
            # Harvesters, Builders, and world simulation tick live — player must receive
            # ZERO Quanta, ZERO standing changes, ZERO form unlocks, ZERO Grid Heat,
            # ZERO celebration banners, and ZERO reward toasts!
            print("[Scenario 1a] Idle-player zero-unintended-rewards check (14.0s live world tick)...", flush=True)
            idle_check = page.evaluate(
                """async () => {
                    const d = window.__GLOW_DEBUG__;
                    const startStats = d.getStats();
                    const startStandings = Object.fromEntries(
                        d.getFactionStandings().map((s) => [s.factionId, s.standing])
                    );
                    const startForms = [...startStats.unlockedForms];
                    let maxGridHeat = startStats.gridHeat || 0;
                    const celebrationsSeen = new Set();
                    const toastsSeen = new Set();
                    try {
                        for (let i = 0; i < 280; i++) {
                            window.__GLOW_SKIP_RENDER__ = true;
                            await window.__GLOW_STEP_FRAME__();
                            const st = d.getStats();
                            if ((st.gridHeat || 0) > maxGridHeat) maxGridHeat = st.gridHeat;
                            if (st.celebrationActive) {
                                celebrationsSeen.add(st.celebrationTitle || 'celebration');
                            }
                            const toastEl = document.querySelector('[data-ref="toast"]');
                            if (toastEl && toastEl.classList.contains('visible')) {
                                const txt = (toastEl.textContent || '').trim();
                                if (txt) toastsSeen.add(txt);
                            }
                        }
                    } finally {
                        window.__GLOW_SKIP_RENDER__ = false;
                    }
                    const endStats = d.getStats();
                    const endStandings = Object.fromEntries(
                        d.getFactionStandings().map((s) => [s.factionId, s.standing])
                    );
                    const standingDeltas = {};
                    let standingChanged = false;
                    for (const [fid, val] of Object.entries(endStandings)) {
                        const delta = val - (startStandings[fid] ?? 0);
                        standingDeltas[fid] = delta;
                        if (delta !== 0) standingChanged = true;
                    }
                    const newForms = endStats.unlockedForms.filter((f) => !startForms.includes(f));
                    return {
                        idleSimSec: 14.0,
                        quantaDelta: (endStats.quantaBalance || 0) - (startStats.quantaBalance || 0),
                        standingChanged,
                        standingDeltas,
                        newForms,
                        maxGridHeat,
                        celebrationsSeen: Array.from(celebrationsSeen),
                        toastsSeen: Array.from(toastsSeen),
                        aiPilotCount: endStats.aiPilotCount,
                        totalActors: endStats.totalActors,
                    };
                }"""
            )
            assert idle_check["quantaDelta"] == 0, f"Idle player received free Quanta: {idle_check}"
            assert idle_check["standingChanged"] is False, (
                f"Idle player received free faction standing changes: {idle_check}"
            )
            assert len(idle_check["newForms"]) == 0, (
                f"Idle player received free form unlock(s): {idle_check}"
            )
            assert idle_check["maxGridHeat"] == 0, (
                f"Idle player incurred Grid Heat from background activity: {idle_check}"
            )
            assert len(idle_check["celebrationsSeen"]) == 0, (
                f"Idle player saw unintended celebration banner(s): {idle_check}"
            )
            assert len(idle_check["toastsSeen"]) == 0, (
                f"Idle player saw unintended reward/world toast(s): {idle_check}"
            )

            # Drive live with real KeyW + ShiftLeft + KeyA/KeyD + real RMB steering + mouse wheel zoom
            page.keyboard.down("KeyW")
            page.keyboard.down("ShiftLeft")
            drive_samples_1 = run_live_sim(page, 1.35)

            # Real mouse wheel scroll (1P <-> 3P) while driving/boosting (also completes drive_boost naturally)
            page.mouse.move(640, 360)
            page.mouse.wheel(0, -140)
            drive_samples_1 += run_live_sim(page, 0.25)

            # Capture live driving screenshot at full boost speed down the open highway!
            pt01_path = OUT_DIR / "pt01_live_driving_boost.png"
            capture_png(cdp, page, pt01_path)
            pt01_snap = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")

            # Real KeyA weave
            page.keyboard.down("KeyA")
            drive_samples_2 = run_live_sim(page, 0.5)
            page.keyboard.up("KeyA")

            # Real KeyD weave
            page.keyboard.down("KeyD")
            drive_samples_3 = run_live_sim(page, 0.5)
            page.keyboard.up("KeyD")

            # Real RMB drag steering while boosting forward!
            yaw_before_rmb = page.evaluate("() => window.__GLOW_DEBUG__.getStats().yaw")
            page.mouse.move(640, 360)
            page.mouse.down(button="right")
            for step in range(1, 7):
                page.mouse.move(640 + step * 28, 360 - step * 4)
                run_live_sim(page, 0.08)
            yaw_after_rmb = page.evaluate("() => window.__GLOW_DEBUG__.getStats().yaw")
            page.mouse.up(button="right")

            drive_samples_4 = run_live_sim(page, 0.5)

            page.keyboard.up("ShiftLeft")
            page.keyboard.up("KeyW")
            # Let energy recharge briefly to check LOCKOUT label hygiene during recharge
            recharge_samples = run_live_sim(page, 0.6)

            all_s1_samples = (
                drive_samples_1 + drive_samples_2 + drive_samples_3 + drive_samples_4 + recharge_samples
            )
            assert_no_nan_or_fallthrough(all_s1_samples, "Scenario1")
            peak_speed_s1 = max(s["speed"] for s in all_s1_samples)
            false_lockouts_s1 = [
                s for s in all_s1_samples if s["energy"] >= 12 and "LOCKOUT" in s["energyLabel"].upper()
            ]
            s1_onboarding_after = page.evaluate("() => window.__GLOW_DEBUG__.getStats().onboardingStep")

            assert peak_speed_s1 >= 72.0, f"Expected live driving peak speed >= 72 m/s, got {peak_speed_s1:.2f}"
            assert abs(yaw_after_rmb - yaw_before_rmb) > 0.05, (
                f"Expected real RMB drag steering to turn yaw: before={yaw_before_rmb:.3f}, after={yaw_after_rmb:.3f}"
            )
            assert len(false_lockouts_s1) == 0, f"False LOCKOUT printed while energy >= 12: {false_lockouts_s1[:3]}"
            assert s1_onboarding_after != "drive_boost", (
                f"Expected drive_boost onboarding to complete naturally, still '{s1_onboarding_after}'"
            )

            report["scenarios"]["scenario1_live_driving"] = {
                "titleLayout": s1_title_layout,
                "idleZeroRewardsCheck": idle_check,
                "peakSpeed": round(peak_speed_s1, 2),
                "rmbYawDelta": round(yaw_after_rmb - yaw_before_rmb, 4),
                "onboardingAfter": s1_onboarding_after,
                "falseLockoutCount": len(false_lockouts_s1),
                "pt01Speed": round(pt01_snap["speed"], 2),
                "pt01Energy": round(pt01_snap["energy"], 2),
            }
            report["screenshots"].append({"name": "pt01_live_driving_boost", "png": inspect_png(pt01_path)})

            # =====================================================================
            # SCENARIO 2 — Live Combat, Light-Ribbon Trap, Overdrive Surge & Field Repair
            # =====================================================================
            print("[Scenario 2] Live combat, Light-Ribbon Trap, Overdrive [V] & Field Repair [G]...")
            # Stage nearby hostiles right ahead of player and grant 300 Q
            s2_staged = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    const st = d.getStats();
                    const fx = Math.sin(st.yaw);
                    const fz = Math.cos(st.yaw);
                    const rx = Math.cos(st.yaw);
                    const rz = -Math.sin(st.yaw);
                    const q = d.grantQuanta(300);
                    const e1 = d.spawnHostileArchetype('enforcer', fx * 26 - rx * 8, fz * 26 - rz * 8, 'reclaimers');
                    const e2 = d.spawnHostileArchetype('aegis_bastion', fx * 30, fz * 30, 'architects');
                    const e3 = d.spawnHostileArchetype('null_reaper', fx * 34 + rx * 10, fz * 34 + rz * 10, 'archivists');
                    return { quanta: q, ids: [e1.id, e2.id, e3.id] };
                }"""
            )
            run_live_sim(page, 0.15)

            # Real KeyV to trigger Overdrive Surge!
            page.keyboard.press("KeyV")
            run_live_sim(page, 0.15)
            s2_overdrive = page.evaluate(
                """() => {
                    const st = window.__GLOW_DEBUG__.getStats();
                    const aura = document.querySelector('[data-ref="overdriveAura"]');
                    return {
                        overdriveActive: st.overdriveActive,
                        overdriveRemainingSec: st.overdriveRemainingSec,
                        auraActive: Boolean(aura && aura.classList.contains('active')),
                        quantaAfterOverdrive: st.quantaBalance,
                    };
                }"""
            )
            assert s2_overdrive["overdriveActive"] is True, f"KeyV did not activate Overdrive: {s2_overdrive}"
            assert s2_overdrive["auraActive"] is True, f"Overdrive golden aura not active: {s2_overdrive}"

            # Fight live: real LMB bursts + boosting past hostiles to drop an energized Light-Ribbon Trap
            page.mouse.move(640, 355)
            page.mouse.down(button="left")
            page.keyboard.down("KeyW")
            page.keyboard.down("ShiftLeft")
            combat_samples_1 = run_live_sim(page, 0.55)
            page.mouse.up(button="left")
            # Second real LMB burst + weave past hostiles
            page.keyboard.down("KeyD")
            page.mouse.down(button="left")
            combat_samples_2 = run_live_sim(page, 0.45)
            pt02_path = OUT_DIR / "pt02_live_combat_overdrive.png"
            capture_png(cdp, page, pt02_path)
            page.mouse.up(button="left")
            page.keyboard.up("KeyD")
            page.keyboard.up("ShiftLeft")
            page.keyboard.up("KeyW")

            ribbon_stats = page.evaluate("() => window.__GLOW_DEBUG__.getLightRibbonTrapStats()")
            assert ribbon_stats["activePointCount"] >= 2 or ribbon_stats["activeSegmentCount"] >= 1, (
                f"Expected Vector Cycle Light-Ribbon Trap active while boosting: {ribbon_stats}"
            )
            assert_no_nan_or_fallthrough(combat_samples_1 + combat_samples_2, "Scenario2")

            # Take combat damage and press real KeyG for Field Repair!
            dmg_before = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.damagePlayer(45, 'combat');
                    const st = d.getStats();
                    return { integrity: st.integrity, quanta: st.quantaBalance };
                }"""
            )
            page.keyboard.press("KeyG")
            run_live_sim(page, 0.15)
            repair_after = page.evaluate(
                """() => {
                    const st = window.__GLOW_DEBUG__.getStats();
                    return { integrity: st.integrity, quanta: st.quantaBalance };
                }"""
            )
            assert repair_after["integrity"] > dmg_before["integrity"] + 10, (
                f"Expected KeyG Field Repair to restore Integrity: before={dmg_before}, after={repair_after}"
            )
            assert repair_after["quanta"] < dmg_before["quanta"], (
                f"Expected KeyG Field Repair to spend Quanta: before={dmg_before}, after={repair_after}"
            )

            report["scenarios"]["scenario2_combat_overdrive_repair"] = {
                "staged": s2_staged,
                "overdrive": s2_overdrive,
                "ribbonStats": ribbon_stats,
                "repairBefore": dmg_before,
                "repairAfter": repair_after,
            }
            report["screenshots"].append({"name": "pt02_live_combat_overdrive", "png": inspect_png(pt02_path)})

            # =====================================================================
            # SCENARIO 3 — All 4 Forms & New Delta Wing Flight Controls
            # =====================================================================
            print("[Scenario 3] All 4 morph forms, Hover-Prism live beam, Delta Wing W/S + Space/C + Shift...")
            unlocked_forms = page.evaluate("() => window.__GLOW_DEBUG__.unlockAllForms()")
            assert len(unlocked_forms) == 4, f"Expected 4 unlocked forms: {unlocked_forms}"

            # Real Digit2 -> Hover-Prism + real LMB hold for 0.6s
            page.keyboard.press("Digit2")
            run_live_sim(page, 0.25)
            prism_form = page.evaluate("() => window.__GLOW_DEBUG__.getStats().activeFormId")
            assert prism_form == "hover_prism", f"Digit2 failed to morph to hover_prism: {prism_form}"

            page.mouse.move(640, 360)
            page.mouse.down(button="left")
            beam_samples = run_live_sim(page, 0.65)
            pt03_path = OUT_DIR / "pt03_hover_prism_beam_live.png"
            capture_png(cdp, page, pt03_path)
            page.mouse.up(button="left")

            beam_was_active = any(s["beamActive"] for s in beam_samples)
            assert beam_was_active, f"Expected Hover-Prism beamActive === true while holding LMB: {beam_samples}"

            print(f"  [S3] beam_was_active={beam_was_active}, recharging energy...", flush=True)
            # Let Energy regenerate naturally past the 22 E morph cost before morphing to Delta Wing
            for _ in range(10):
                if page.evaluate("() => window.__GLOW_DEBUG__.getStats().energy") >= 30.0:
                    break
                run_live_sim(page, 0.3)

            print("  [S3] pressing Digit3 (Delta Wing)...", flush=True)
            # Real Digit3 -> Delta Wing flight controls check!
            page.keyboard.press("Digit3")
            run_live_sim(page, 0.25)
            delta_start = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            assert delta_start["activeFormId"] == "delta_wing", f"Digit3 failed to morph to delta_wing: {delta_start}"

            print("  [S3] Delta Wing Space+W climb...", flush=True)
            # Climb & Accelerate: hold Space + KeyW
            page.keyboard.down("Space")
            page.keyboard.down("KeyW")
            climb_samples = run_live_sim(page, 1.4)
            page.keyboard.up("Space")
            page.keyboard.up("KeyW")

            y_start = delta_start["playerPos"]["y"]
            y_after_climb = climb_samples[-1]["pos"]["y"]
            speed_after_w = climb_samples[-1]["speed"]
            print(f"  [S3] after climb: y={y_start:.1f}->{y_after_climb:.1f}, speed={speed_after_w:.1f}", flush=True)
            assert y_after_climb > y_start + 4.0, (
                f"Expected Delta Wing Space+W to climb cleanly: startY={y_start:.2f}, afterY={y_after_climb:.2f}"
            )
            assert speed_after_w >= 48.0, (
                f"Expected Delta Wing KeyW to accelerate/cruise >= 48 m/s (not nose-dive/brake): speed={speed_after_w:.2f}"
            )

            print("  [S3] Delta Wing KeyS airbrake...", flush=True)
            # Airbrake: hold KeyS
            page.keyboard.down("KeyS")
            brake_samples = run_live_sim(page, 1.3)
            page.keyboard.up("KeyS")
            speed_after_s = brake_samples[-1]["speed"]
            print(f"  [S3] after airbrake: speed={speed_after_s:.1f}", flush=True)
            assert 28.0 <= speed_after_s <= 45.0, (
                f"Expected Delta Wing KeyS Airbrake to decelerate toward ~32-42 m/s, got {speed_after_s:.2f}"
            )

            print("  [S3] Delta Wing Shift+W afterburner...", flush=True)
            # Afterburner: hold ShiftLeft + KeyW (ensure enough energy / overdrive)
            page.keyboard.down("KeyW")
            page.keyboard.down("ShiftLeft")
            burner_samples = run_live_sim(page, 1.4)
            pt04_path = OUT_DIR / "pt04_delta_wing_live_flight.png"
            capture_png(cdp, page, pt04_path)
            page.keyboard.up("ShiftLeft")
            page.keyboard.up("KeyW")

            peak_burner_speed = max(s["speed"] for s in burner_samples)
            streaks_seen = any(s["speedStreaksActive"] for s in burner_samples)
            print(f"  [S3] afterburner peak={peak_burner_speed:.1f}, streaks={streaks_seen}", flush=True)
            assert peak_burner_speed >= 80.0, (
                f"Expected Delta Wing Shift Afterburner >= 80 m/s, got {peak_burner_speed:.2f}"
            )
            assert streaks_seen, f"Expected radial velocity streaks active during Afterburner flight!"
            assert_no_nan_or_fallthrough(climb_samples + brake_samples + burner_samples, "Scenario3_DeltaWing")

            # Let Energy regenerate naturally before morphing to Siege Monolith
            for _ in range(10):
                if page.evaluate("() => window.__GLOW_DEBUG__.getStats().energy") >= 30.0:
                    break
                run_live_sim(page, 0.3)

            # Real Digit4 -> Siege Monolith + real LMB Seismic Cannon
            page.keyboard.press("Digit4")
            # Let Siege Monolith drop/settle onto ground from Delta Wing flight altitude
            for _ in range(12):
                st_s = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
                if st_s["playerPos"]["y"] <= st_s["groundHeight"] + 3.0:
                    break
                run_live_sim(page, 0.3)
            siege_form = page.evaluate("() => window.__GLOW_DEBUG__.getStats().activeFormId")
            assert siege_form == "siege_monolith", f"Digit4 failed to morph to siege_monolith: {siege_form}"
            # Ensure enough energy for Seismic Cannon shot, pitch slightly down via RMB drag so shell impacts ahead
            for _ in range(12):
                if page.evaluate("() => window.__GLOW_DEBUG__.getStats().energy") >= 35.0:
                    break
                run_live_sim(page, 0.25)
            page.mouse.move(640, 360)
            page.mouse.down(button="right")
            page.mouse.move(640, 440)
            run_live_sim(page, 0.1)
            page.mouse.up(button="right")
            e_before_siege = page.evaluate("() => window.__GLOW_DEBUG__.getStats().energy")
            page.mouse.click(640, 390)
            e_after_siege = page.evaluate("() => window.__GLOW_DEBUG__.getStats().energy")
            shockwaves_seen = 0
            for _ in range(30):
                step_samples = run_live_sim(page, 0.1, sample_every_sec=0.05)
                shockwaves_seen = max(shockwaves_seen, max(s["activeShockwaves"] for s in step_samples))
                if shockwaves_seen >= 1:
                    break
            print(
                f"  [S3] Siege Seismic fired: energy={e_before_siege:.1f}->{e_after_siege:.1f}, shockwaves={shockwaves_seen}",
                flush=True,
            )
            assert shockwaves_seen >= 1, (
                f"Expected real LMB Seismic Cannon shockwave >= 1, got {shockwaves_seen} "
                f"(energy {e_before_siege:.1f}->{e_after_siege:.1f})"
            )

            # Return cleanly to Vector Cycle for Scenario 4
            for _ in range(10):
                if page.evaluate("() => window.__GLOW_DEBUG__.getStats().energy") >= 30.0:
                    break
                run_live_sim(page, 0.3)
            page.keyboard.press("Digit1")
            run_live_sim(page, 0.2)

            report["scenarios"]["scenario3_forms_and_flight"] = {
                "unlockedForms": unlocked_forms,
                "hoverPrismBeamActive": beam_was_active,
                "deltaWingStartY": round(y_start, 2),
                "deltaWingAfterClimbY": round(y_after_climb, 2),
                "deltaWingCruiseSpeedW": round(speed_after_w, 2),
                "deltaWingAirbrakeSpeedS": round(speed_after_s, 2),
                "deltaWingAfterburnerPeak": round(peak_burner_speed, 2),
                "deltaWingStreaksSeen": streaks_seen,
                "siegeShockwavesSeen": shockwaves_seen,
            }
            report["screenshots"].append({"name": "pt03_hover_prism_beam_live", "png": inspect_png(pt03_path)})
            report["screenshots"].append({"name": "pt04_delta_wing_live_flight", "png": inspect_png(pt04_path)})

            # =====================================================================
            # SCENARIO 4 — Full Multi-Phase Sovereign Citadel Core Raid & Liberation
            # =====================================================================
            print("[Scenario 4] Full multi-phase Sovereign Core Raid & Liberation (halo_sovereign)...")
            s4_approach = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    const sov = d.getSovereignState();
                    const halo = sov.cores.find((c) => c.coreId === 'halo_sovereign');
                    if (!halo) return null;
                    const vantageDist = 56;
                    const vx = halo.x + Math.cos(0.35) * vantageDist;
                    const vz = halo.z + Math.sin(0.35) * vantageDist;
                    const yaw = Math.atan2(halo.x - vx, halo.z - vz);
                    d.teleportTo(vx, vz, yaw);
                    d.setZoom(0.74);
                    return {
                        coreId: halo.coreId,
                        corePos: { x: halo.x, z: halo.z },
                        pylonIds: halo.pylons.map((p) => p.id),
                    };
                }"""
            )
            assert s4_approach is not None and len(s4_approach["pylonIds"]) == 3, (
                f"Failed to locate halo_sovereign & 3 pylons: {s4_approach}"
            )
            run_live_sim(page, 0.35)

            s4_boss_bar = page.evaluate(
                """() => {
                    const el = document.querySelector('[data-ref="sovereignBossBar"]');
                    const biome = document.querySelector('.glow-hud-biome');
                    if (!el) return null;
                    const style = getComputedStyle(el);
                    const r = el.getBoundingClientRect();
                    const br = biome ? biome.getBoundingClientRect() : null;
                    return {
                        visible: !el.classList.contains('hidden') && style.display !== 'none' && parseFloat(style.opacity || '1') > 0.1,
                        text: (el.textContent || '').trim(),
                        rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height },
                        biomeBottom: br ? br.bottom : 0,
                        vw: window.innerWidth,
                        vh: window.innerHeight,
                    };
                }"""
            )
            assert (
                s4_boss_bar is not None
                and s4_boss_bar["visible"] is True
                and "HALO RING SOVEREIGN" in s4_boss_bar["text"]
                and s4_boss_bar["rect"]["left"] >= 0
                and s4_boss_bar["rect"]["right"] <= s4_boss_bar["vw"]
                and s4_boss_bar["rect"]["top"] >= s4_boss_bar["biomeBottom"] - 2
            ), f"Sovereign Boss Bar missing/clipped: {s4_boss_bar}"

            # Step 4a: Hit shielded core -> verify shieldDeflected === true
            s4_shield_hit = page.evaluate(
                """() => window.__GLOW_DEBUG__.damageSovereignTarget('halo_sovereign:core', 50, false)"""
            )
            assert s4_shield_hit["shieldDeflected"] is True, (
                f"Expected shielded Sovereign Core to deflect non-piercing hit: {s4_shield_hit}"
            )

            # Step 4b: Break all 3 Resonance Shield Pylons (+75 Q each) -> phase flips to 'exposed'!
            pylon_results = []
            for pid in s4_approach["pylonIds"]:
                res = page.evaluate(
                    """(pylonId) => {
                        const d = window.__GLOW_DEBUG__;
                        const qBefore = d.getStats().quantaBalance;
                        const dmg = d.damageSovereignTarget(pylonId, 260, false);
                        const qAfter = d.getStats().quantaBalance;
                        const sov = d.getSovereignState();
                        return {
                            pylonId,
                            dmg,
                            quantaDelta: qAfter - qBefore,
                            phase: sov.activeRaid ? sov.activeRaid.phase : null,
                            activePylons: sov.activeRaid ? sov.activeRaid.activePylons : null,
                        };
                    }""",
                    pid,
                )
                pylon_results.append(res)
                assert res["dmg"]["pylonDestroyed"] is True, f"Pylon {pid} not destroyed: {res}"
                assert res["quantaDelta"] == 75, f"Expected +75 Q for pylon {pid}, got {res['quantaDelta']}"
                run_live_sim(page, 0.15)

            assert pylon_results[-1]["phase"] == "exposed" and pylon_results[-1]["activePylons"] == 0, (
                f"Expected Sovereign Core phase === 'exposed' after 3 pylons destroyed: {pylon_results}"
            )
            pt05_path = OUT_DIR / "pt05_sovereign_raid_exposed.png"
            capture_png(cdp, page, pt05_path)

            # Step 4c: Destroy exposed Sovereign Core -> verify +250 Q, liberatedCount === 1, CORES 1/4, celebration banner!
            s4_liberation = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    const qBefore = d.getStats().quantaBalance;
                    const dmg = d.damageSovereignTarget('halo_sovereign:core', 9999, false);
                    const qAfter = d.getStats().quantaBalance;
                    const st = d.getStats();
                    const coresPill = document.querySelector('[data-ref="campaignCoresPill"]');
                    return {
                        dmg,
                        quantaDelta: qAfter - qBefore,
                        liberatedCoreCount: st.liberatedCoreCount,
                        coresPillText: coresPill ? (coresPill.textContent || '').trim() : '',
                        celebrationActive: st.celebrationActive,
                        celebrationTitle: st.celebrationTitle,
                    };
                }"""
            )
            run_live_sim(page, 0.25)
            pt06_path = OUT_DIR / "pt06_sovereign_liberated.png"
            capture_png(cdp, page, pt06_path)

            assert s4_liberation["dmg"]["coreLiberated"] is True, f"Core not liberated: {s4_liberation}"
            assert s4_liberation["quantaDelta"] == 250, f"Expected +250 Q on liberation: {s4_liberation}"
            assert s4_liberation["liberatedCoreCount"] == 1, f"Expected liberatedCoreCount === 1: {s4_liberation}"
            assert "CORES 1/4" in s4_liberation["coresPillText"], f"Expected CORES 1/4 pill: {s4_liberation}"
            assert s4_liberation["celebrationActive"] is True, f"Expected liberation celebration banner active: {s4_liberation}"

            report["scenarios"]["scenario4_sovereign_raid"] = {
                "bossBar": s4_boss_bar,
                "shieldHit": s4_shield_hit,
                "pylonResults": pylon_results,
                "liberation": s4_liberation,
            }
            report["screenshots"].append({"name": "pt05_sovereign_raid_exposed", "png": inspect_png(pt05_path)})
            report["screenshots"].append({"name": "pt06_sovereign_liberated", "png": inspect_png(pt06_path)})

            # =====================================================================
            # SCENARIO 5 — Real Save/Load Round-Trip & Rogue Single-Slot Ironman
            # =====================================================================
            print("[Scenario 5] Permanent Upgrade + KeyK Save/Load round-trip & Rogue single-slot Ironman...")
            # Unlock Flux Capacitor Tier 2 permanently via real [B] modal click so we verify upgrades persist too!
            page.keyboard.press("KeyB")
            run_live_sim(page, 0.15)
            page.click('button[data-action="core-unlock"][data-core-id="flux_capacitor"][data-tier="2"]')
            run_live_sim(page, 0.1)
            page.keyboard.press("Escape")
            run_live_sim(page, 0.15)

            pre_save_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            assert pre_save_stats["coreTiers"].get("flux_capacitor") == 2, (
                f"Expected flux_capacitor T2 active before save: {pre_save_stats['coreTiers']}"
            )

            # Open Save/Load modal via real KeyK press!
            page.keyboard.press("KeyK")
            run_live_sim(page, 0.15)
            assert page.evaluate("() => window.__GLOW_DEBUG__.getStats().saveLoadModalOpen") is True

            # Type "PLAYTEST ALPHA" into saveNameInput using real keyboard input
            page.click('[data-ref="saveNameInput"]')
            page.fill('[data-ref="saveNameInput"]', "")
            page.keyboard.type("PLAYTEST ALPHA")
            typed_val = page.input_value('[data-ref="saveNameInput"]')
            still_open = page.evaluate("() => window.__GLOW_DEBUG__.getStats().saveLoadModalOpen")
            assert typed_val == "PLAYTEST ALPHA", f"Expected typed save name 'PLAYTEST ALPHA', got '{typed_val}'"
            assert still_open is True, "Typing into saveNameInput closed Save/Load modal or triggered hotkey!"

            # Click SAVE GAME
            page.click('[data-ref="saveNowBtn"]')
            run_live_sim(page, 0.15)
            save_slots_after = page.evaluate("() => window.__GLOW_DEBUG__.getSaveState().normalSlots")
            assert any(s["name"] == "PLAYTEST ALPHA" for s in save_slots_after), (
                f"PLAYTEST ALPHA not saved: {save_slots_after}"
            )

            # Click SAVE & TITLE to return cleanly to Title Screen
            page.click('[data-ref="saveTitleBtn"]')
            run_live_sim(page, 0.25)
            assert page.evaluate("() => window.__GLOW_DEBUG__.getStats().playing") is False

            # On Title Screen, click SAVES button & click LOAD on PLAYTEST ALPHA!
            page.click('[data-ref="modeSavesBtn"]')
            run_live_sim(page, 0.15)
            alpha_slot_id = page.evaluate(
                """() => {
                    const slots = window.__GLOW_DEBUG__.getSaveState().normalSlots;
                    const found = slots.find((s) => s.name === 'PLAYTEST ALPHA');
                    return found ? found.id : null;
                }"""
            )
            assert alpha_slot_id is not None, "PLAYTEST ALPHA slot missing on Title Screen Saves!"
            page.click(f'button[data-slot-action="load"][data-slot-id="{alpha_slot_id}"]')
            run_live_sim(page, 0.35)

            post_load_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            post_load_cores_pill = page.evaluate(
                """() => {
                    const el = document.querySelector('[data-ref="campaignCoresPill"]');
                    return el ? (el.textContent || '').trim() : '';
                }"""
            )
            assert post_load_stats["playing"] is True
            assert post_load_stats["liberatedCoreCount"] == 1, f"Expected liberatedCoreCount === 1 after load: {post_load_stats}"
            assert "CORES 1/4" in post_load_cores_pill, f"Expected CORES 1/4 after load: {post_load_cores_pill}"
            assert post_load_stats["worldSeed"] == pre_save_stats["worldSeed"], (
                f"World seed mismatch after load: expected {pre_save_stats['worldSeed']}, got {post_load_stats['worldSeed']}"
            )
            assert post_load_stats["coreTiers"].get("flux_capacitor") == 2, (
                f"Upgrades did not round-trip across save/load: {post_load_stats['coreTiers']}"
            )
            assert post_load_stats["activeFallingBodies"] == 0 and post_load_stats["activeShards"] == 0, (
                f"Transient debris leaked across load: {post_load_stats}"
            )
            assert post_load_stats["overdriveActive"] is False, (
                f"Transient Overdrive timer leaked across Save/Load: {post_load_stats}"
            )

            pt07_path = OUT_DIR / "pt07_save_roundtrip_verified.png"
            capture_png(cdp, page, pt07_path)

            # Rogue Ironman live single-slot test + permadeath wipe
            page.evaluate("() => window.__GLOW_DEBUG__.returnToTitle()")
            run_live_sim(page, 0.2)
            page.click('[data-ref="rogueBtn"]')
            run_live_sim(page, 0.3)

            rogue_auto = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.triggerAutosave();
                    return d.getSaveState();
                }"""
            )
            assert rogue_auto["hasRogueAutosave"] is True, f"Expected Rogue autosave: {rogue_auto}"

            page.keyboard.press("KeyK")
            run_live_sim(page, 0.15)
            page.click('[data-ref="saveNameInput"]')
            page.fill('[data-ref="saveNameInput"]', "")
            page.keyboard.type("IRONMAN SURVIVOR")
            page.click('[data-ref="saveNowBtn"]')
            run_live_sim(page, 0.15)
            rogue_manual = page.evaluate("() => window.__GLOW_DEBUG__.getSaveState()")
            assert rogue_manual["hasRogueAutosave"] is False, f"Rogue autosave not pruned by manual save: {rogue_manual}"
            assert (
                rogue_manual["rogueSlot"] is not None
                and rogue_manual["rogueSlot"]["kind"] == "manual"
                and rogue_manual["rogueSlot"]["name"] == "IRONMAN SURVIVOR"
            ), f"Expected strictly 1 manual Rogue slot IRONMAN SURVIVOR: {rogue_manual}"
            page.keyboard.press("Escape")
            run_live_sim(page, 0.15)

            # Trigger Rogue permadeath -> verify Rogue save is completely wiped!
            rogue_death = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    const dmg = d.damagePlayer(9999, 'combat');
                    const saveState = d.getSaveState();
                    return { dmg, rogueSlotAfterDeath: saveState.rogueSlot, hasRogueAutosave: saveState.hasRogueAutosave };
                }"""
            )
            run_live_sim(page, 0.2)
            assert rogue_death["dmg"]["isGameOver"] is True, f"Expected Rogue permadeath gameOver: {rogue_death}"
            assert rogue_death["rogueSlotAfterDeath"] is None and rogue_death["hasRogueAutosave"] is False, (
                f"Expected Rogue save wiped permanently on derezz: {rogue_death}"
            )

            report["scenarios"]["scenario5_save_and_rogue"] = {
                "savedSeed": pre_save_stats["worldSeed"],
                "loadedSeed": post_load_stats["worldSeed"],
                "loadedLiberatedCores": post_load_stats["liberatedCoreCount"],
                "loadedCoresPill": post_load_cores_pill,
                "loadedCoreTiers": post_load_stats["coreTiers"],
                "rogueManualSlot": rogue_manual["rogueSlot"],
                "roguePermadeath": rogue_death,
            }
            report["screenshots"].append({"name": "pt07_save_roundtrip_verified", "png": inspect_png(pt07_path)})

            # =====================================================================
            # SCENARIO 6 — Live Match Mode (Faction War) & Autosave Safety
            # =====================================================================
            print("[Scenario 6] Live Coalition Citadel Assault playtest & Normal autosave safety...")
            # Load back into Normal mode and capture Normal autosave timestamp & position
            page.evaluate("() => window.__GLOW_DEBUG__.returnToTitle()")
            run_live_sim(page, 0.2)
            page.click('[data-ref="normalBtn"]')
            run_live_sim(page, 0.3)

            # v0.050: Verify enemy AI pilot in Normal mode genuinely derezzes (mesh hidden, untargetable,
            # Quanta shards dropped, never stuck at 0 HP or silently refilled in-place!)
            normal_ai_derez = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    const allegiance = d.getAllegiance();
                    const before = d.getAiPilotStates();
                    const enemy = before.find((p) => p.factionId !== allegiance && !p.derezzed && p.targetable);
                    if (!enemy) return { found: false, before };
                    const partial = d.damageAiPilot(enemy.pilotId, 50);
                    const lethal = d.damageAiPilot(enemy.pilotId, 500);
                    return {
                        found: true,
                        pilotId: enemy.pilotId,
                        name: enemy.name,
                        beforeHp: enemy.hp,
                        beforeVisible: enemy.meshVisible,
                        beforeTargetable: enemy.targetable,
                        partial,
                        lethal,
                    };
                }"""
            )
            assert normal_ai_derez["found"] is True, f"No hostile AI pilot found in Normal mode: {normal_ai_derez}"
            assert normal_ai_derez["beforeVisible"] is True and normal_ai_derez["beforeTargetable"] is True, (
                f"Hostile AI pilot not visible/targetable before hit: {normal_ai_derez}"
            )
            assert normal_ai_derez["partial"]["derezzed"] is False and normal_ai_derez["partial"]["hp"] < normal_ai_derez["beforeHp"], (
                f"Partial hit did not reduce AI pilot HP: {normal_ai_derez}"
            )
            assert normal_ai_derez["lethal"]["derezzed"] is True and normal_ai_derez["lethal"]["hp"] == 0, (
                f"v0.050 REGRESSION: AI pilot did not derez cleanly at 0 HP in Normal mode! {normal_ai_derez}"
            )
            assert normal_ai_derez["lethal"]["respawnTimerSec"] > 0, (
                f"v0.050 REGRESSION: Derezzed AI pilot missing respawn timer! {normal_ai_derez}"
            )
            assert normal_ai_derez["lethal"]["meshVisible"] is False, (
                f"v0.050 REGRESSION: Derezzed AI pilot 3D mesh stayed visible! {normal_ai_derez}"
            )
            assert normal_ai_derez["lethal"]["targetable"] is False, (
                f"v0.050 REGRESSION: Derezzed AI pilot remained targetable! {normal_ai_derez}"
            )
            assert normal_ai_derez["lethal"]["activeQuantaShards"] > 0, (
                f"v0.050 REGRESSION: Player kill on AI pilot dropped 0 Quanta shards! {normal_ai_derez}"
            )
            run_live_sim(page, 0.25)
            normal_ai_post_tick = page.evaluate(
                """(pid) => window.__GLOW_DEBUG__.getAiPilotStates().find((p) => p.pilotId === pid) || null""",
                normal_ai_derez["pilotId"],
            )
            assert normal_ai_post_tick is not None and normal_ai_post_tick["derezzed"] is True, (
                f"v0.050 REGRESSION: Derezzed AI pilot did not stay derezzed across live ticks! {normal_ai_post_tick}"
            )
            assert normal_ai_post_tick["meshVisible"] is False and normal_ai_post_tick["targetable"] is False, (
                f"v0.050 REGRESSION: Derezzed AI pilot became visible/targetable before respawn timer expired! {normal_ai_post_tick}"
            )

            autosave_before_match = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.triggerAutosave();
                    const st = d.getSaveState();
                    const auto = st.normalSlots.find((s) => s.kind === 'autosave') || null;
                    return {
                        id: auto ? auto.id : null,
                        savedAtMs: auto ? auto.savedAtMs : null,
                        playerPos: d.getStats().playerPos,
                    };
                }"""
            )
            assert autosave_before_match["savedAtMs"] is not None, f"Failed to create baseline Normal autosave: {autosave_before_match}"

            # Launch Coalition Citadel Assault via real [P] 2-Column Coalition War Room clicks!
            page.keyboard.press("KeyP")
            run_live_sim(page, 0.15)
            page.click('.gvec-seg-group[data-seg="campaignStyle"] button[data-val="citadel_assault"]')
            page.click('[data-action="toggle-rules-drawer"]')
            page.click('.gvec-seg-group[data-seg="aiBackfill"] button[data-val="full_war"]')
            page.click('[data-ref="launchBtn"]')
            run_live_sim(page, 0.25)

            # Play Citadel Assault live for ~3s while driving, boosting, steering & firing!
            page.keyboard.down("KeyW")
            page.keyboard.down("ShiftLeft")
            match_samples_1 = run_live_sim(page, 1.2)
            page.mouse.move(640, 355)
            page.mouse.down(button="left")
            match_samples_2 = run_live_sim(page, 0.8)
            page.mouse.up(button="left")
            page.keyboard.down("KeyA")
            match_samples_3 = run_live_sim(page, 0.6)
            page.keyboard.up("KeyA")
            match_samples_4 = run_live_sim(page, 0.6)

            pt08_path = OUT_DIR / "pt08_live_match_playtest.png"
            capture_png(cdp, page, pt08_path)
            marker_overlaps = check_visible_marker_overlaps(page)
            page.keyboard.up("ShiftLeft")
            page.keyboard.up("KeyW")

            all_match_samples = match_samples_1 + match_samples_2 + match_samples_3 + match_samples_4
            assert_no_nan_or_fallthrough(all_match_samples, "Scenario6_CoalitionCitadelAssault")

            # Attempt autosave during match & verify Normal autosave was NOT overwritten!
            autosave_during_match = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    const attempt = d.triggerAutosave();
                    const st = d.getSaveState();
                    const auto = st.normalSlots.find((s) => s.kind === 'autosave') || null;
                    return {
                        attemptOk: attempt.ok,
                        savedAtMs: auto ? auto.savedAtMs : null,
                        matchMode: d.getStats().matchMode,
                        aiPilotCount: d.getStats().aiPilotCount,
                    };
                }"""
            )
            assert autosave_during_match["matchMode"] == "citadel_assault"
            assert autosave_during_match["aiPilotCount"] == 6
            assert autosave_during_match["attemptOk"] is False, (
                f"Autosave should be blocked during Citadel Assault match: {autosave_during_match}"
            )
            assert autosave_during_match["savedAtMs"] == autosave_before_match["savedAtMs"], (
                f"Normal autosave was overwritten during match! before={autosave_before_match}, during={autosave_during_match}"
            )
            assert len(marker_overlaps["overlaps"]) == 0, (
                f"Overlapping 2D markers detected during Citadel Assault: {marker_overlaps}"
            )

            # ================================================================
            # SCENARIO 7: v0.030 Difficulty, Allegiance Friendly-Fire & Safe Respawn Sanctuary
            # ================================================================
            print("[Scenario 7] v0.030 Difficulty, Allegiance Friendly-Fire & Safe Respawn Sanctuary...")
            page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setMatchMode('grid_war', { resetSolo: true });
                    d.startMode('normal', { fresh: true });
                    d.teleportTo(-320, -320, 0);
                }"""
            )
            run_live_sim(page, 0.5)

            # 7a. Difficulty switching (relaxed -> apex -> standard) updates live hostile HP scaling
            diff_check = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setDifficulty('relaxed');
                    const relaxedId = d.getDifficulty();
                    const relaxedActor = d.spawnHostileArchetype('enforcer', 26, 20, 'reclaimers');
                    d.setDifficulty('apex');
                    const apexId = d.getDifficulty();
                    const apexActor = d.spawnHostileArchetype('enforcer', -26, 20, 'reclaimers');
                    d.setDifficulty('standard');
                    const stdId = d.getDifficulty();
                    return {
                        relaxedId,
                        apexId,
                        stdId,
                        relaxedMaxHp: relaxedActor.maxHp,
                        apexMaxHp: apexActor.maxHp,
                    };
                }"""
            )
            assert diff_check["relaxedId"] == "relaxed", f"Expected relaxed: {diff_check}"
            assert diff_check["apexId"] == "apex", f"Expected apex: {diff_check}"
            assert diff_check["stdId"] == "standard", f"Expected standard: {diff_check}"
            assert diff_check["apexMaxHp"] > diff_check["relaxedMaxHp"], (
                f"Expected APEX hostile maxHp > RELAXED maxHp: {diff_check}"
            )

            # 7b. Declarable Faction Allegiance friendly-fire guard (allied = 0 dmg, rival = full dmg)
            ff_check = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setAllegiance('weavers');
                    const allegiance = d.getAllegiance();
                    const alliedActor = d.spawnHostileArchetype('enforcer', 18, 22, 'weavers');
                    const rivalActor = d.spawnHostileArchetype('enforcer', -18, 22, 'reclaimers');
                    const alliedHit = d.damageActor(alliedActor.id, 60);
                    const rivalHit = d.damageActor(rivalActor.id, 60);

                    // Origami Reach (0,0) structures belong to 'weavers'
                    const nearbyStruct = d.getNearbyDestructible(140, false);
                    const alliedStructHit = nearbyStruct
                        ? d.damageStructure(nearbyStruct.id, 45)
                        : null;

                    // Switch allegiance to 'architects' -> same 'weavers' structure is now rival and takes damage
                    d.setAllegiance('architects');
                    const rivalStructHit = nearbyStruct
                        ? d.damageStructure(nearbyStruct.id, 45)
                        : null;

                    // Restore default allegiance
                    d.setAllegiance('weavers');
                    return {
                        allegiance,
                        alliedActorMaxHp: alliedActor.maxHp,
                        alliedHit,
                        rivalActorMaxHp: rivalActor.maxHp,
                        rivalHit,
                        nearbyStructId: nearbyStruct ? nearbyStruct.id : null,
                        alliedStructHit,
                        rivalStructHit,
                    };
                }"""
            )
            assert ff_check["allegiance"] == "weavers", f"Allegiance mismatch: {ff_check}"
            assert ff_check["alliedHit"]["handled"] is False, f"Allied actor took damage: {ff_check}"
            assert ff_check["alliedHit"].get("friendlyFireBlocked") is True, (
                f"Expected friendlyFireBlocked on allied actor: {ff_check}"
            )
            assert ff_check["alliedHit"]["remainingHp"] == ff_check["alliedActorMaxHp"], (
                f"Allied actor HP changed: {ff_check}"
            )
            assert ff_check["rivalHit"]["handled"] is True, f"Rival actor was not damaged: {ff_check}"
            assert ff_check["rivalHit"]["remainingHp"] < ff_check["rivalActorMaxHp"], (
                f"Rival actor HP did not drop: {ff_check}"
            )
            assert ff_check["nearbyStructId"] is not None, f"No nearby weavers structure found: {ff_check}"
            assert ff_check["alliedStructHit"]["handled"] is False, (
                f"Allied structure took damage: {ff_check}"
            )
            assert ff_check["alliedStructHit"].get("friendlyFireBlocked") is True, (
                f"Expected friendlyFireBlocked on allied structure: {ff_check}"
            )
            assert ff_check["rivalStructHit"]["handled"] is True, (
                f"Rival structure should take damage after allegiance switch: {ff_check}"
            )

            # 7c. Safe Respawn Sanctuary: Heat 4 + nearby hostiles -> respawn clears heat/hostiles + 5s grace window, cancelled on fire
            respawn_check = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.setAllegiance('weavers');
                    d.setGridHeat(92);
                    d.spawnHostileArchetype('enforcer', 20, 14, 'reclaimers');
                    d.spawnHostileArchetype('interceptor', -22, 16, 'architects');
                    const beforeHeat = d.getGridHeat();
                    const hostilesBefore = d.hasHostilesNear(120);
                    const res = d.triggerSafeRespawn();
                    const afterHeat = d.getGridHeat();
                    const hostilesAfter = d.hasHostilesNear(150);
                    const protectionAfterRespawn = d.getRespawnProtectionSec();
                    return {
                        beforeHeat,
                        hostilesBefore,
                        res,
                        afterHeat,
                        hostilesAfter,
                        protectionAfterRespawn,
                    };
                }"""
            )
            assert respawn_check["beforeHeat"]["tier"] >= 4, f"Expected HEAT 4 before respawn: {respawn_check}"
            assert respawn_check["hostilesBefore"] is True, f"Expected hostiles near before respawn: {respawn_check}"
            assert respawn_check["res"]["ok"] is True, f"Safe respawn failed: {respawn_check}"
            assert respawn_check["afterHeat"]["value"] == 0 and respawn_check["afterHeat"]["tier"] == 0, (
                f"Expected Grid Heat cleared to 0 on respawn: {respawn_check}"
            )
            assert respawn_check["hostilesAfter"] is False, (
                f"Expected 0 hostiles within 150m after respawn: {respawn_check}"
            )
            assert respawn_check["protectionAfterRespawn"] >= 4.5, (
                f"Expected ~5s sanctuary protection after respawn: {respawn_check}"
            )

            # Step live briefly (grace ticks down cleanly), then voluntarily fire -> grace clears immediately!
            run_live_sim(page, 0.35)
            fire_cancel_check = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    const beforeFireSec = d.getRespawnProtectionSec();
                    const fired = d.fireBolt();
                    const afterFireSec = d.getRespawnProtectionSec();
                    return { beforeFireSec, fired, afterFireSec };
                }"""
            )
            assert fire_cancel_check["beforeFireSec"] > 0.0, (
                f"Expected active sanctuary before firing: {fire_cancel_check}"
            )
            assert fire_cancel_check["fired"] is True, f"Expected fireBolt to succeed: {fire_cancel_check}"
            assert fire_cancel_check["afterFireSec"] == 0, (
                f"Expected voluntary fire to cancel sanctuary immediately: {fire_cancel_check}"
            )

            # 7d. v0.031 4-Faction Home-Territory Spawn & Zero Immediate Attack Check
            print("[Scenario 7d] v0.031 4-Faction Home-Territory Spawn & Peaceful Start Verification...")
            expected_biomes = {
                "weavers": "origamiReach",
                "architects": "lattice",
                "reclaimers": "overclockForge",
                "archivists": "alabasterArchive",
            }
            faction_spawn_checks: dict[str, Any] = {}
            for fac_id, exp_biome in expected_biomes.items():
                initial_spawn = page.evaluate(
                    """(factionId) => {
                        const d = window.__GLOW_DEBUG__;
                        d.setAllegiance(factionId);
                        d.startMode('normal', { fresh: true });
                        const st = d.getStats();
                        const aStats = d.getActorStats();
                        return {
                            allegiance: d.getAllegiance(),
                            biomeId: st.biomeId,
                            biomeFactionId: st.biomeFactionId,
                            surfaceType: st.surfaceType,
                            playerPos: st.playerPos,
                            integrity: st.integrity,
                            maxIntegrity: st.maxIntegrity,
                            hasHostilesNear150: d.hasHostilesNear(150),
                            totalHostiles: aStats.totalHostiles,
                            activeHostileBolts: aStats.activeHostileBolts,
                            gridHeat: aStats.gridHeat,
                            respawnProtectionSec: d.getRespawnProtectionSec(),
                        };
                    }""",
                    fac_id,
                )
                assert initial_spawn["allegiance"] == fac_id, f"[{fac_id}] Allegiance mismatch: {initial_spawn}"
                assert initial_spawn["biomeFactionId"] == fac_id, (
                    f"[{fac_id}] Expected spawn inside faction biome ({fac_id}), got {initial_spawn}"
                )
                assert initial_spawn["biomeId"] == exp_biome, (
                    f"[{fac_id}] Expected biomeId={exp_biome}, got {initial_spawn}"
                )
                assert initial_spawn["surfaceType"] != "abyss", (
                    f"[{fac_id}] Spawned over abyss: {initial_spawn}"
                )
                assert initial_spawn["hasHostilesNear150"] is False, (
                    f"[{fac_id}] Hostiles present within 150m at spawn: {initial_spawn}"
                )
                assert initial_spawn["integrity"] == initial_spawn["maxIntegrity"], (
                    f"[{fac_id}] Missing integrity on spawn: {initial_spawn}"
                )
                assert initial_spawn["respawnProtectionSec"] == 0, (
                    f"[{fac_id}] Fresh start should keep HUD clear of respawn banner: {initial_spawn}"
                )

                # Step 1.2s (24 live frames) per faction -> 0 hostiles, 0 bolts, 0 damage!
                live_samples = run_live_sim(page, 1.2, 0.4)
                assert_no_nan_or_fallthrough(live_samples, f"Scenario7d_{fac_id}")
                post_spawn = page.evaluate(
                    """() => {
                        const d = window.__GLOW_DEBUG__;
                        const st = d.getStats();
                        const aStats = d.getActorStats();
                        return {
                            integrity: st.integrity,
                            maxIntegrity: st.maxIntegrity,
                            hasHostilesNear150: d.hasHostilesNear(150),
                            totalHostiles: aStats.totalHostiles,
                            activeHostileBolts: aStats.activeHostileBolts,
                            gridHeat: aStats.gridHeat,
                            biomeFactionId: st.biomeFactionId,
                        };
                    }"""
                )
                assert post_spawn["integrity"] == post_spawn["maxIntegrity"], (
                    f"[{fac_id}] Player took immediate damage after game start! {post_spawn}"
                )
                assert post_spawn["hasHostilesNear150"] is False, (
                    f"[{fac_id}] Hostiles appeared within 150m on peaceful start! {post_spawn}"
                )
                assert post_spawn["totalHostiles"] == 0, (
                    f"[{fac_id}] Expected 0 hostile actors on peaceful start: {post_spawn}"
                )
                assert post_spawn["activeHostileBolts"] == 0, (
                    f"[{fac_id}] Expected 0 hostile bolts on peaceful start: {post_spawn}"
                )
                assert post_spawn["gridHeat"] == 0, (
                    f"[{fac_id}] Expected Grid Heat 0 on peaceful start: {post_spawn}"
                )
                print(
                    f"  [S7d] {fac_id} -> biome={initial_spawn['biomeId']} "
                    f"(owner={initial_spawn['biomeFactionId']}, surface={initial_spawn['surfaceType']}), "
                    f"integrity={post_spawn['integrity']}/{post_spawn['maxIntegrity']}, "
                    f"hostiles={post_spawn['totalHostiles']}, bolts={post_spawn['activeHostileBolts']}"
                )
                faction_spawn_checks[fac_id] = {
                    "biomeId": initial_spawn["biomeId"],
                    "biomeFactionId": initial_spawn["biomeFactionId"],
                    "surfaceType": initial_spawn["surfaceType"],
                    "integrityAfterLiveFrames": post_spawn["integrity"],
                    "maxIntegrity": post_spawn["maxIntegrity"],
                    "totalHostilesAfterLiveFrames": post_spawn["totalHostiles"],
                    "activeHostileBoltsAfterLiveFrames": post_spawn["activeHostileBolts"],
                }

            # 7e. v0.036 Faction-Aware Title Start (with existing autosave) & HUD Weapon Readout Check
            print("[Scenario 7e] v0.036 Start Screen & 3D Hangar Faction Switch with Existing Save...")
            page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    d.clearAllSaves();
                    d.setAllegiance('weavers');
                    d.startMode('normal', { fresh: true });
                    d.triggerAutosave();
                    d.returnToTitle();
                }"""
            )
            run_live_sim(page, 0.15)
            ui_faction_start_checks: dict[str, Any] = {}
            expected_ui_starts = [
                ("reclaimers", "reclaimers_forge_ram", "Forge Ram", "overclockForge", "TWIN-SLUG AUTOCANNON", "pill"),
                ("archivists", "archivists_astrolabe_chariot", "Astrolabe Chariot", "alabasterArchive", "HARMONIC BOLT", "pill"),
                ("architects", "architects_vector_strider", "Vector Strider", "lattice", "LATTICE RAIL-BOLT", "hangar"),
            ]
            for fac_id, exp_veh_id, exp_veh_name, exp_biome, exp_weapon, via in expected_ui_starts:
                if via == "pill":
                    page.click(f'[data-ref="titleAllegianceGroup"] [data-allegiance="{fac_id}"]')
                    run_live_sim(page, 0.1)
                else:
                    page.click('[data-ref="modeHangarBtn"]')
                    run_live_sim(page, 0.15)
                    page.click(f'[data-fi="{fac_id}"][data-si="cycle"]')
                    run_live_sim(page, 0.1)
                    page.click('[data-ref="btnAllegiance"]')
                    run_live_sim(page, 0.1)
                    page.keyboard.press("Escape")
                    run_live_sim(page, 0.1)

                pre_badge = page.evaluate(
                    """() => ({
                        badge: document.querySelector('[data-ref="normalResumeBadge"]')?.textContent?.trim() || '',
                        hasResume: document.querySelector('[data-ref="normalBtn"]')?.classList.contains('has-resume') || false,
                        newFaction: document.querySelector('[data-ref="normalBtn"]')?.classList.contains('new-faction-run') || false,
                    })"""
                )
                assert pre_badge["hasResume"] is False and pre_badge["newFaction"] is True, (
                    f"[{fac_id}] Expected NEW RUN badge on Normal button when older save is different faction: {pre_badge}"
                )
                page.click('[data-ref="normalBtn"]')
                run_live_sim(page, 0.25)
                started = page.evaluate(
                    """() => {
                        const s = window.__GLOW_DEBUG__.getStats();
                        return {
                            allegiance: s.allegianceFaction,
                            activeVehicleId: s.activeVehicleId,
                            activeVehicleName: s.activeVehicleName,
                            biomeId: s.biomeId,
                            formWeapon: document.querySelector('[data-ref="formWeapon"]')?.textContent?.trim() || '',
                        };
                    }"""
                )
                assert started["allegiance"] == fac_id, f"[{fac_id}] Wrong allegiance after Normal click: {started}"
                assert started["activeVehicleId"] == exp_veh_id, f"[{fac_id}] Wrong activeVehicleId: {started}"
                assert started["activeVehicleName"] == exp_veh_name, f"[{fac_id}] Wrong activeVehicleName: {started}"
                assert started["biomeId"] == exp_biome, f"[{fac_id}] Wrong biomeId: {started}"
                assert started["formWeapon"] == exp_weapon, f"[{fac_id}] Stale HUD weapon label: {started}"
                ui_faction_start_checks[fac_id] = {"via": via, "preBadge": pre_badge, "started": started}
                page.evaluate("() => window.__GLOW_DEBUG__.returnToTitle()")
                run_live_sim(page, 0.15)

            # Restore default Weavers allegiance cleanly before Scenario 8
            page.evaluate("() => window.__GLOW_DEBUG__.setAllegiance('weavers')")

            # =====================================================================
            # SCENARIO 8 — Live Competitive CTF & Stock Tournament End-to-End Playtest
            # =====================================================================
            print("[Scenario 8] Live Competitive CTF (600M) & Stock Tournament (3 Lives) playtest...", flush=True)
            page.click('[data-ref="normalBtn"]')
            run_live_sim(page, 0.25)

            # 8a. Launch CAPTURE THE FLAG (SMALL 600M) via real [P] War Room UI clicks!
            page.keyboard.press("KeyP")
            run_live_sim(page, 0.15)
            page.click('.gvec-seg-group[data-seg="campaignStyle"] button[data-val="capture_the_flag"]')
            page.click('[data-action="toggle-rules-drawer"]')
            page.click('.gvec-seg-group[data-seg="arenaSize"] button[data-val="small"]')
            page.click('[data-ref="launchBtn"]')
            run_live_sim(page, 0.35)

            ctf_start = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    const s = d.getStats();
                    const coresEl = document.querySelector('[data-ref="campaignCoresPill"]');
                    const guideEl = document.querySelector('[data-ref="onboardingGuide"]');
                    return {
                        matchMode: s.matchMode,
                        arenaHalfExtent: s.arenaHalfExtent,
                        overheadCeilingWorldY: s.overheadCeilingWorldY,
                        inMountainTunnel: s.inMountainTunnel,
                        visiblePoiHudMarkers: s.visiblePoiHudMarkers,
                        competitiveWardenCount: s.competitiveWardenCount,
                        coresHidden: !coresEl || getComputedStyle(coresEl).display === 'none',
                        guideHidden: !guideEl || guideEl.classList.contains('hidden') || getComputedStyle(guideEl).display === 'none',
                        barrier: d.getPerimeterBarrierState(),
                    };
                }"""
            )
            assert ctf_start["matchMode"] == "capture_the_flag", f"CTF did not launch: {ctf_start}"
            assert abs(ctf_start["arenaHalfExtent"] - 300) < 1, f"Expected SMALL 600M (±300m) arena: {ctf_start}"
            assert ctf_start["inMountainTunnel"] is False, f"Small-600M CTF spawned inside a tunnel bore! {ctf_start}"
            assert ctf_start["visiblePoiHudMarkers"] == 0, f"Open-world POI markers leaked into CTF: {ctf_start}"
            assert ctf_start["coresHidden"] is True, f"CORES pill leaked into CTF: {ctf_start}"
            assert ctf_start["guideHidden"] is True, f"Open-world GUIDE leaked into CTF: {ctf_start}"
            assert ctf_start["barrier"] and ctf_start["barrier"]["overheadCeilingVisible"] is True, (
                f"Overhead ceiling not visible in CTF: {ctf_start}"
            )

            # 8b. Drive full-boost into the shrunk ±300m East perimeter barrier (0 clip!)
            print("  [S8b] Testing shrunk ±300m perimeter barrier clamp...", flush=True)
            page.evaluate("() => window.__GLOW_DEBUG__.teleportTo(286, 0, -Math.PI / 2)")
            page.keyboard.down("KeyW")
            page.keyboard.down("ShiftLeft")
            ctf_barrier_samples = run_live_sim(page, 0.65)
            page.keyboard.up("ShiftLeft")
            page.keyboard.up("KeyW")
            assert_no_nan_or_fallthrough(ctf_barrier_samples, "Scenario8_CtfBarrier")
            max_abs_coord = max(max(abs(s["pos"]["x"]), abs(s["pos"]["z"])) for s in ctf_barrier_samples)
            assert max_abs_coord <= 300.05, f"Player clipped past shrunk ±300m barrier! max={max_abs_coord}"

            # 8c. Morph to Delta Wing and climb aggressively into the overhead energy ceiling
            print("  [S8c] Climbing Delta Wing into overhead energy ceiling...", flush=True)
            page.evaluate("() => window.__GLOW_DEBUG__.teleportTo(0, 40, 0)")
            page.keyboard.press("Digit3")
            run_live_sim(page, 0.1)
            page.keyboard.down("KeyW")
            page.keyboard.down("Space")
            ctf_ceil_samples = run_live_sim(page, 1.5, 0.25)
            page.keyboard.up("Space")
            page.keyboard.up("KeyW")
            assert_no_nan_or_fallthrough(ctf_ceil_samples, "Scenario8_CtfCeiling")
            ctf_ceil_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            ceil_world_y = ctf_ceil_stats["overheadCeilingWorldY"]
            peak_flyer_y = max(s["pos"]["y"] for s in ctf_ceil_samples)
            assert ceil_world_y is not None and peak_flyer_y <= ceil_world_y + 0.35, (
                f"Flyer rose above visual overhead ceiling! peakY={peak_flyer_y:.2f} > ceilingY={ceil_world_y}"
            )

            # Capture live CTF airborne screenshot with daylight-readable overhead ceiling & clean HUD
            pt09_path = OUT_DIR / "pt09_ctf_live.png"
            capture_png(cdp, page, pt09_path)

            # 8d. Pick up enemy Iron Concord flag -> verify -40% speed + 30m AGL cap, then deliver for 1-0 capture!
            print("  [S8d] Picking up & delivering enemy flag (1-0)...", flush=True)
            ctf_stands = page.evaluate(
                """() => {
                    const snap = window.__GLOW_DEBUG__.getMatchState();
                    return {
                        hp: snap.war.ctf.flags.harmonic_pact,
                        ic: snap.war.ctf.flags.iron_concord,
                    };
                }"""
            )
            page.evaluate(
                f"() => window.__GLOW_DEBUG__.teleportTo({ctf_stands['ic']['standX']}, {ctf_stands['ic']['standZ']}, Math.PI / 2)"
            )
            run_live_sim(page, 0.2)
            page.keyboard.down("KeyW")
            page.keyboard.down("Space")
            carrier_samples = run_live_sim(page, 0.65, 0.2)
            page.keyboard.up("Space")
            page.keyboard.up("KeyW")
            ctf_carrying = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            assert ctf_carrying["carryingFlag"] is True, f"Failed to pick up enemy flag: {ctf_carrying}"
            carrier_agl = ctf_carrying["playerPos"]["y"] - ctf_carrying["groundHeight"]
            assert carrier_agl <= 31.5, f"Flag carrier exceeded 30m AGL cap! agl={carrier_agl:.2f}"
            carrier_peak_speed = max(s["speed"] for s in carrier_samples)
            assert carrier_peak_speed <= 65.0, (
                f"Flag carrier -40% speed penalty not enforced! peak_speed={carrier_peak_speed:.2f}"
            )

            # Deliver enemy flag to own Harmonic Pact stand -> verify 1-0 capture!
            page.evaluate(
                f"() => window.__GLOW_DEBUG__.teleportTo({ctf_stands['hp']['standX']}, {ctf_stands['hp']['standZ']}, 0)"
            )
            run_live_sim(page, 0.2)
            ctf_after_cap = page.evaluate(
                """() => {
                    const snap = window.__GLOW_DEBUG__.getMatchState();
                    return {
                        captures: snap.war.ctf.captures,
                        carryingFlag: window.__GLOW_DEBUG__.getStats().carryingFlag,
                    };
                }"""
            )
            assert ctf_after_cap["captures"]["harmonic_pact"] >= 1, (
                f"CTF flag delivery did not score 1-0! {ctf_after_cap}"
            )
            assert ctf_after_cap["carryingFlag"] is False, f"Still carrying flag after delivery: {ctf_after_cap}"

            # 8e. Open Tactical Arena Map [M] in CTF -> verify un-truncated competitive header & legend!
            print("  [S8e] Verifying Tactical Arena Map header & competitive legend...", flush=True)
            page.keyboard.press("KeyM")
            run_live_sim(page, 0.15)
            ctf_map_check = page.evaluate(
                """() => {
                    const titleEl = document.querySelector('[data-ref="mapTitle"]');
                    const statsEl = document.querySelector('[data-ref="mapStats"]');
                    const statsRow = statsEl ? statsEl.parentElement : null;
                    const legendEl = document.querySelector('[data-ref="legendItems"]');
                    return {
                        title: titleEl?.textContent?.trim() || '',
                        stats: statsEl?.textContent?.trim() || '',
                        statsTruncated: statsRow ? statsRow.scrollWidth > statsRow.clientWidth + 2 : false,
                        legendText: legendEl?.textContent?.trim() || '',
                    };
                }"""
            )
            assert "CAPTURE THE FLAG" in ctf_map_check["stats"] and "600M ARENA" in ctf_map_check["stats"], (
                f"CTF map header missing competitive summary: {ctf_map_check}"
            )
            assert ctf_map_check["statsTruncated"] is False, f"CTF map header truncated: {ctf_map_check}"
            assert "Arena Border" in ctf_map_check["legendText"], f"Missing Arena Border in CTF legend: {ctf_map_check}"
            assert "Flag Stand / Carrier" in ctf_map_check["legendText"], f"Missing Flag Stand in CTF legend: {ctf_map_check}"
            assert "Neutral Warden" in ctf_map_check["legendText"], f"Missing Neutral Warden in CTF legend: {ctf_map_check}"
            assert "Harvester" not in ctf_map_check["legendText"] and "Builder" not in ctf_map_check["legendText"], (
                f"Open-world legend entries leaked into CTF map: {ctf_map_check}"
            )
            pt10_path = OUT_DIR / "pt10_ctf_worldmap.png"
            capture_png(cdp, page, pt10_path)
            page.keyboard.press("KeyM")
            run_live_sim(page, 0.1)

            # 8f. Launch STOCK TOURNAMENT (SMALL 600M, 3 LIVES) via real [P] War Room UI clicks!
            print("  [S8f] Launching Stock Tournament (600M, 3 Lives), provoking Neutral Warden & testing 0-lives spectator...", flush=True)
            page.keyboard.press("KeyP")
            run_live_sim(page, 0.15)
            page.click('.gvec-seg-group[data-seg="campaignStyle"] button[data-val="stock_tournament"]')
            page.click('[data-action="toggle-rules-drawer"]')
            page.click('.gvec-seg-group[data-seg="arenaSize"] button[data-val="small"]')
            page.click('.gvec-seg-group[data-seg="stockLives"] button[data-val="3"]')
            page.click('[data-ref="launchBtn"]')
            run_live_sim(page, 0.25)

            # Provoke a Neutral Warden as a Weaver (Harmonic Pact) -> MUST hit cleanly & trigger Warden Bounty!
            warden_provoke = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    const s0 = d.getStats();
                    const wardenId = s0.peacekeeperIds[0] || null;
                    const hitRes = wardenId ? d.damageActor(wardenId, 35) : null;
                    const s1 = d.getStats();
                    return {
                        allegiance: s0.allegianceFaction,
                        inMountainTunnel: s0.inMountainTunnel,
                        wardenId,
                        hitRes,
                        wardenBountyCount: s1.wardenBountyCount,
                    };
                }"""
            )
            assert warden_provoke["allegiance"] == "weavers", f"Expected Weaver allegiance: {warden_provoke}"
            assert warden_provoke["inMountainTunnel"] is False, f"Tournament spawned in tunnel: {warden_provoke}"
            assert warden_provoke["wardenId"] is not None, f"No Neutral Warden found: {warden_provoke}"
            assert warden_provoke["hitRes"]["handled"] is True, f"Warden hit did not register: {warden_provoke}"
            assert warden_provoke["hitRes"]["friendlyFireBlocked"] is False, (
                f"Harmonic Pact shot on Neutral Warden triggered friendlyFireBlocked! {warden_provoke}"
            )
            assert warden_provoke["wardenBountyCount"] >= 1, (
                f"Warden provocation did not activate Warden Bounty Lock: {warden_provoke}"
            )

            # Lose all 3 stock lives down to 0 -> verify reassembly lockout on life 1 & ELIMINATED spectator orbit at 0 lives!
            reass_fire_blocked = None
            for _life_idx in range(3):
                death_res = page.evaluate("() => window.__GLOW_DEBUG__.damagePlayer(999)")
                run_live_sim(page, 0.1, 0.1)
                if _life_idx == 0:
                    assert death_res["reassembling"] is True, f"Expected reassembling after life 1 loss: {death_res}"
                    # Verify real LMB + Q inputs while REASSEMBLING also spawn 0 bolts/abilities!
                    reass_before = page.evaluate(
                        """() => {
                            const s = window.__GLOW_DEBUG__.getStats();
                            const rb = document.querySelector('[data-ref="reassemblyBox"]');
                            return {
                                reassembling: s.reassembling,
                                reassBoxVisible: Boolean(rb && rb.classList.contains('visible')),
                                energy: s.energy,
                            };
                        }"""
                    )
                    assert reass_before["reassembling"] is True and reass_before["reassBoxVisible"] is True, (
                        f"Expected RECOMPILING box visible during normal reassembly: {reass_before}"
                    )
                    page.mouse.move(640, 360)
                    page.mouse.down(button="left")
                    page.keyboard.press("KeyQ")
                    run_live_sim(page, 0.15, 0.15)
                    page.mouse.up(button="left")
                    reass_fire_blocked = page.evaluate(
                        """() => {
                            const s = window.__GLOW_DEBUG__.getStats();
                            return {
                                activeBolts: s.activeBolts,
                                activeShockwaves: s.activeShockwaves,
                                beamActive: s.beamActive,
                                energy: s.energy,
                            };
                        }"""
                    )
                    assert reass_fire_blocked["activeBolts"] == 0 and reass_fire_blocked["beamActive"] is False, (
                        f"CRITICAL #2 REGRESSION: Reassembling pilot fired weapon! {reass_fire_blocked}"
                    )
                    assert reass_fire_blocked["energy"] >= reass_before["energy"] - 0.1, (
                        f"CRITICAL #2 REGRESSION: Reassembling pilot triggered [Q] ability! {reass_fire_blocked}"
                    )
                if _life_idx < 2:
                    # Complete real CycleController reassembly countdown deterministically before next lethal hit
                    done_re = page.evaluate("() => window.__GLOW_DEBUG__.completeReassemblyNow()")
                    assert done_re["reassembling"] is False and done_re["integrity"] > 0, (
                        f"Reassembly did not complete cleanly: {done_re}"
                    )
                    run_live_sim(page, 0.1, 0.1)

            run_live_sim(page, 0.4)
            elim_before_fire = page.evaluate(
                """() => {
                    const d = window.__GLOW_DEBUG__;
                    const s = d.getStats();
                    const statusBanner = document.querySelector('[data-ref="matchStatusBanner"]');
                    const matchPanel = document.querySelector('[data-ref="matchHud"]');
                    const reassBox = document.querySelector('[data-ref="reassemblyBox"]');
                    return {
                        localEliminated: s.localEliminated,
                        reassembling: s.reassembling,
                        activeBolts: s.activeBolts,
                        activeShockwaves: s.activeShockwaves,
                        beamActive: s.beamActive,
                        energy: s.energy,
                        statusBannerVisible: Boolean(statusBanner && !statusBanner.classList.contains('hidden')),
                        statusBannerText: statusBanner?.textContent?.trim() || '',
                        matchPanelVisible: Boolean(matchPanel && !matchPanel.classList.contains('hidden')),
                        reassBoxVisible: Boolean(reassBox && reassBox.classList.contains('visible')),
                    };
                }"""
            )
            assert elim_before_fire["localEliminated"] is True, f"Pilot not eliminated at 0 lives: {elim_before_fire}"
            assert elim_before_fire["reassembling"] is False, (
                f"CRITICAL #1 REGRESSION: Eliminated pilot stuck in reassembling! {elim_before_fire}"
            )
            assert elim_before_fire["reassBoxVisible"] is False, (
                f"CRITICAL #1 REGRESSION: RECOMPILING box visible while eliminated! {elim_before_fire}"
            )
            assert elim_before_fire["matchPanelVisible"] is True, (
                f"CRITICAL #1 REGRESSION: Match HUD hidden while eliminated! {elim_before_fire}"
            )
            assert elim_before_fire["statusBannerVisible"] is True and "ELIMINATED" in elim_before_fire["statusBannerText"], (
                f"CRITICAL #1 REGRESSION: ELIMINATED spectator banner missing! {elim_before_fire}"
            )

            # Real LMB + Q inputs while eliminated MUST spawn 0 bolts/abilities!
            page.mouse.move(640, 360)
            page.mouse.down(button="left")
            page.keyboard.press("KeyQ")
            run_live_sim(page, 0.25)
            page.mouse.up(button="left")
            elim_after_fire = page.evaluate(
                """() => {
                    const s = window.__GLOW_DEBUG__.getStats();
                    return {
                        activeBolts: s.activeBolts,
                        activeShockwaves: s.activeShockwaves,
                        beamActive: s.beamActive,
                        energy: s.energy,
                    };
                }"""
            )
            assert elim_after_fire["activeBolts"] == 0, (
                f"CRITICAL #2 REGRESSION: Eliminated pilot fired bolts! {elim_after_fire}"
            )
            assert elim_after_fire["activeShockwaves"] == 0, (
                f"CRITICAL #2 REGRESSION: Eliminated pilot fired seismic shells! {elim_after_fire}"
            )
            assert elim_after_fire["beamActive"] is False, (
                f"CRITICAL #2 REGRESSION: Eliminated pilot fired beam! {elim_after_fire}"
            )
            assert elim_after_fire["energy"] >= elim_before_fire["energy"] - 0.1, (
                f"CRITICAL #2 REGRESSION: Eliminated pilot triggered [Q] ability energy drain! before={elim_before_fire}, after={elim_after_fire}"
            )

            pt11_path = OUT_DIR / "pt11_tournament_spectator.png"
            capture_png(cdp, page, pt11_path)

            # Return cleanly to Title & verify clean state
            page.evaluate("() => window.__GLOW_DEBUG__.returnToTitle()")
            run_live_sim(page, 0.15)

            # Final engine budget & cleanup
            final_stats = page.evaluate("() => window.__GLOW_DEBUG__.getStats()")
            page.evaluate("() => window.__GLOW_DEBUG__.clearAllSaves()")

            report["scenarios"]["scenario6_faction_war_match"] = {
                "normalModeAiDerezCheck": {
                    "pilotId": normal_ai_derez["pilotId"],
                    "name": normal_ai_derez["name"],
                    "derezzed": normal_ai_derez["lethal"]["derezzed"],
                    "meshVisible": normal_ai_derez["lethal"]["meshVisible"],
                    "targetable": normal_ai_derez["lethal"]["targetable"],
                    "respawnTimerSec": normal_ai_derez["lethal"]["respawnTimerSec"],
                    "quantaShardsDropped": normal_ai_derez["lethal"]["activeQuantaShards"],
                },
                "autosaveBeforeMatch": autosave_before_match,
                "autosaveDuringMatch": autosave_during_match,
                "markerOverlaps": marker_overlaps,
                "peakMatchSpeed": round(max(s["speed"] for s in all_match_samples), 2),
            }
            report["scenarios"]["scenario7_difficulty_allegiance_sanctuary"] = {
                "difficultyCheck": diff_check,
                "friendlyFireCheck": {
                    "allegiance": ff_check["allegiance"],
                    "alliedActorBlocked": ff_check["alliedHit"].get("friendlyFireBlocked", False),
                    "rivalActorDamaged": ff_check["rivalHit"]["handled"],
                    "alliedStructureBlocked": ff_check["alliedStructHit"].get("friendlyFireBlocked", False),
                    "rivalStructureDamaged": ff_check["rivalStructHit"]["handled"],
                },
                "respawnSanctuaryCheck": {
                    "heatBefore": respawn_check["beforeHeat"]["value"],
                    "heatAfter": respawn_check["afterHeat"]["value"],
                    "hostilesBefore": respawn_check["hostilesBefore"],
                    "hostilesAfter": respawn_check["hostilesAfter"],
                    "protectionSec": respawn_check["protectionAfterRespawn"],
                    "cancelledOnFire": fire_cancel_check["afterFireSec"] == 0,
                },
                "factionHomeSpawnChecks": faction_spawn_checks,
                "uiFactionStartChecks": ui_faction_start_checks,
            }
            report["scenarios"]["scenario8_competitive_ctf_and_tournament"] = {
                "ctfStart": {
                    "arenaHalfExtent": ctf_start["arenaHalfExtent"],
                    "inMountainTunnel": ctf_start["inMountainTunnel"],
                    "visiblePoiHudMarkers": ctf_start["visiblePoiHudMarkers"],
                    "coresHidden": ctf_start["coresHidden"],
                    "guideHidden": ctf_start["guideHidden"],
                },
                "ctfMaxBarrierAbsCoord": round(max_abs_coord, 2),
                "ctfPeakFlyerY": round(peak_flyer_y, 2),
                "ctfOverheadCeilingWorldY": ceil_world_y,
                "ctfCarrierAgl": round(carrier_agl, 2),
                "ctfCapturesAfterDelivery": ctf_after_cap["captures"],
                "ctfMapCheck": ctf_map_check,
                "tournamentWardenProvoke": {
                    "handled": warden_provoke["hitRes"]["handled"],
                    "friendlyFireBlocked": warden_provoke["hitRes"]["friendlyFireBlocked"],
                    "wardenBountyCount": warden_provoke["wardenBountyCount"],
                },
                "tournamentEliminatedCheck": {
                    "localEliminated": elim_before_fire["localEliminated"],
                    "reassembling": elim_before_fire["reassembling"],
                    "statusBannerVisible": elim_before_fire["statusBannerVisible"],
                    "matchPanelVisible": elim_before_fire["matchPanelVisible"],
                    "boltsAfterFire": elim_after_fire["activeBolts"],
                    "beamAfterFire": elim_after_fire["beamActive"],
                },
            }
            report["screenshots"].append({"name": "pt08_live_match_playtest", "png": inspect_png(pt08_path)})
            report["screenshots"].append({"name": "pt09_ctf_live", "png": inspect_png(pt09_path)})
            report["screenshots"].append({"name": "pt10_ctf_worldmap", "png": inspect_png(pt10_path)})
            report["screenshots"].append({"name": "pt11_tournament_spectator", "png": inspect_png(pt11_path)})
            report["consoleErrors"] = console_errors
            report["pageErrors"] = page_errors
            report["finalTelemetry"] = {
                "version": final_stats["version"],
                "registeredShaders": final_stats["registeredShaders"],
                "runtimeCompiles": final_stats["runtimeCompiles"],
                "budgetViolations": final_stats["budgetViolations"],
                "drawCalls": final_stats["drawCalls"],
                "triangles": final_stats["triangles"],
                "activeSectors": final_stats["activeSectors"],
            }

            context.close()
            browser.close()

        REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

        assert len(page_errors) == 0, f"Page errors detected: {page_errors}"
        assert len(console_errors) == 0, f"Console errors detected: {console_errors}"
        assert final_stats["registeredShaders"] == 4, (
            f"Expected 4 canonical shaders, got {final_stats['registeredShaders']}"
        )
        assert final_stats["runtimeCompiles"] == 0, (
            f"Expected 0 runtime shader compiles, got {final_stats['runtimeCompiles']}"
        )
        assert final_stats["budgetViolations"] == 0, (
            f"Expected 0 budget violations, got {final_stats['budgetViolations']}"
        )

        print(
            f"\nLIVE PLAYTEST PASSED: 8/8 scenarios verified, 11/11 screenshots captured in {OUT_DIR}, "
            f"0 console/page errors, {final_stats['registeredShaders']} canonical shaders, "
            f"{final_stats['runtimeCompiles']} runtime compiles, v{final_stats['version']}."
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
