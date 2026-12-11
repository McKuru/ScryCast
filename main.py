from __future__ import annotations

import asyncio
import base64
import copy
import json
import logging
import os
import socket
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any

import uvicorn
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

try:
    import obsws_python as obs
except ImportError:  # pragma: no cover
    obs = None  # type: ignore[assignment]

# ---------------------------------------------------------------------------
# Paths & Logging
# ---------------------------------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent
CONFIG_PATH = BASE_DIR / "config.json"
CLIPS_LOG_PATH = BASE_DIR / "clips_log.txt"
STATIC_DIR = BASE_DIR / "static"

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("dnd-spotlight")


def get_lan_ips() -> list[str]:
    """Yerel ağdaki (LAN) IPv4 adreslerini tespit eder."""
    ips: set[str] = set()
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.settimeout(0.2)
            s.connect(("10.255.255.255", 1))
            ip = s.getsockname()[0]
            if ip and not ip.startswith("127."):
                ips.add(ip)
    except OSError:
        pass

    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = info[4][0]
            if ip and not ip.startswith("127.") and not ip.startswith("169.254."):
                ips.add(ip)
    except OSError:
        pass

    return sorted(ips) or ["127.0.0.1"]


# ---------------------------------------------------------------------------
# Configuration Store with Atomic Write & Two-Way Hot-Reload
# ---------------------------------------------------------------------------
class ConfigStore:
    def __init__(self, path: Path) -> None:
        self.path = path
        self._lock = threading.RLock()
        self.data: dict[str, Any] = {}
        self.last_mtime_ns: int = 0
        self.load()

    def load(self) -> dict[str, Any]:
        with self._lock:
            if not self.path.exists():
                self.data = self._default_config()
                self.save(self.data)
                return copy.deepcopy(self.data)

            raw = self.path.read_text(encoding="utf-8")
            parsed = json.loads(raw)
            self.data = self._normalize(parsed)
            self.last_mtime_ns = self.path.stat().st_mtime_ns
            return copy.deepcopy(self.data)

    def save(self, new_data: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            normalized = self._normalize(new_data)
            tmp_path = self.path.with_suffix(".json.tmp")
            tmp_path.write_text(
                json.dumps(normalized, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
            os.replace(tmp_path, self.path)
            self.data = normalized
            self.last_mtime_ns = self.path.stat().st_mtime_ns
            return copy.deepcopy(self.data)

    def get(self) -> dict[str, Any]:
        with self._lock:
            return copy.deepcopy(self.data)

    def check_external_change(self) -> bool:
        """Dosya dışarıdan bir metin editörüyle değiştirildiyse yeniden yükler."""
        with self._lock:
            try:
                if not self.path.exists():
                    return False
                current_mtime = self.path.stat().st_mtime_ns
                if current_mtime != self.last_mtime_ns:
                    self.load()
                    logger.info("config.json disk üzerinden güncellendi (hot-reload uygulandı).")
                    return True
            except (OSError, json.JSONDecodeError) as exc:
                logger.warning("config.json okunamadı (geçersiz JSON olabilir): %s", exc)
            return False

    @staticmethod
    def _normalize(cfg: dict[str, Any]) -> dict[str, Any]:
        obs_cfg = cfg.setdefault("obs", {})
        obs_cfg.setdefault("host", "127.0.0.1")
        obs_cfg["port"] = int(obs_cfg.get("port", 4455))
        obs_cfg.setdefault("password", "")
        obs_cfg.setdefault("return_to_wide_on_unfocus", True)
        obs_cfg.setdefault("wide_scene", "Masa Sahnesi")
        obs_cfg.setdefault("wide_filter", "Move - Genel Masa")

        dm_cfg = cfg.setdefault("dm_camera", {})
        dm_cfg.setdefault("name", "DM Kamerası")
        dm_cfg.setdefault("trigger_type", "filter")
        dm_cfg.setdefault("obs_scene", "Masa Sahnesi")
        dm_cfg.setdefault("obs_target", "Move - DM")

        overlay_cfg = cfg.setdefault("overlay", {})
        overlay_cfg.setdefault("map_mode_corner", "top-right")

        cfg.setdefault("cameras", [])
        cfg.setdefault("characters", [])
        cfg.setdefault("npcs", [])
        cfg.setdefault("buttons", [])

        if not cfg.get("frame_templates"):
            cfg["frame_templates"] = ConfigStore._default_frame_templates()

        fa = cfg.setdefault("frame_assignments", {})
        fa.setdefault("general", "tpl_general_cinema")
        fa.setdefault("player", "tpl_player_spotlight")
        fa.setdefault("dm", "")
        fa.setdefault("map", "tpl_none")
        if not isinstance(fa.get("cameras"), dict):
            fa["cameras"] = {}
        if not isinstance(fa.get("characters"), dict):
            fa["characters"] = {}

        # Karakterlere canlı istatistik & portre varsayılanlarını eski veriyi bozmadan ekle
        for ch in cfg["characters"]:
            if not isinstance(ch, dict):
                continue
            ch.setdefault("race", "")
            ch.setdefault("level", 1)
            ch.setdefault("portrait_url", "")
            ch["hp_max"] = max(1, int(ch.get("hp_max", 30)))
            ch["hp_current"] = max(0, min(ch["hp_max"], int(ch.get("hp_current", ch["hp_max"]))))
            ch["hp_temp"] = max(0, int(ch.get("hp_temp", 0)))
            ch["ac"] = int(ch.get("ac", 14))
            ch["passive_perception"] = int(ch.get("passive_perception", 12))
            ch["initiative_bonus"] = int(ch.get("initiative_bonus", 0))
            if not isinstance(ch.get("conditions"), list):
                ch["conditions"] = []
            stats = ch.setdefault("stats", {})
            for sk in ("str", "dex", "con", "int", "wis", "cha"):
                stats[sk] = int(stats.get(sk, 10))

        # NPC'lere portre, stat ve HP görünürlük modu varsayılanlarını ekle
        for npc in cfg["npcs"]:
            if not isinstance(npc, dict):
                continue
            npc.setdefault("portrait_url", "")
            npc["hp_max"] = max(1, int(npc.get("hp_max", 40)))
            npc["hp_current"] = max(0, min(npc["hp_max"], int(npc.get("hp_current", npc["hp_max"]))))
            npc["hp_temp"] = max(0, int(npc.get("hp_temp", 0)))
            npc["ac"] = int(npc.get("ac", 13))
            if npc.get("hp_visibility") not in ("hidden", "status", "bar"):
                npc["hp_visibility"] = "status"
            npc.setdefault("dm_note", "")

        # Birleşik 'views' (Görünümler / Kameralar) listesini eski 'cameras' verisinden otomatik geçir
        if not isinstance(cfg.get("views"), list) or len(cfg.get("views", [])) == 0:
            migrated_views: list[dict[str, Any]] = []
            cam_tpl_map = fa.get("cameras", {})
            for cam in cfg.get("cameras", []):
                if not isinstance(cam, dict):
                    continue
                cid = str(cam.get("id", f"view_{len(migrated_views)+1}"))
                if cam.get("is_map"):
                    cat = "map"
                elif cid == "cam_table" or "genel" in str(cam.get("name", "")).lower():
                    cat = "general"
                else:
                    cat = "player"

                # İlk bağlı karakteri bul (eğer oyuncu görünümüyse)
                linked_char = ""
                if cat == "player":
                    for ch in cfg.get("characters", []):
                        if isinstance(ch, dict) and ch.get("camera_id") == cid:
                            linked_char = str(ch.get("id", ""))
                            break

                default_tpl = (
                    cam_tpl_map.get(cid)
                    or (fa.get("map") if cat == "map" else fa.get("general") if cat == "general" else fa.get("player"))
                    or ""
                )
                migrated_views.append(
                    {
                        "id": cid,
                        "name": str(cam.get("name", "Görünüm")),
                        "category": cat,
                        "obs_scene": str(cam.get("obs_scene", "")),
                        "obs_source": str(cam.get("obs_source", "")),
                        "trigger_type": str(cam.get("trigger_type", "scene")),
                        "obs_target": str(cam.get("obs_target", "")),
                        "frame_template_id": str(default_tpl),
                        "character_id": linked_char,
                    }
                )
            cfg["views"] = migrated_views

        for vw in cfg["views"]:
            if not isinstance(vw, dict):
                continue
            if vw.get("category") not in ("player", "general", "map", "npc_dm"):
                vw["category"] = "general"
            vw.setdefault("obs_scene", "")
            vw.setdefault("obs_source", "")
            vw.setdefault("trigger_type", "scene")
            vw.setdefault("obs_target", "")
            vw.setdefault("frame_template_id", "")
            vw.setdefault("character_id", "")

        ov = cfg.setdefault("overlay", {})
        ov.setdefault("map_mode_corner", "top-right")
        ov.setdefault("sfx_enabled", True)
        try:
            ov["sfx_volume"] = max(0.0, min(1.0, float(ov.get("sfx_volume", 0.65))))
        except (TypeError, ValueError):
            ov["sfx_volume"] = 0.65
        return cfg

    @staticmethod
    def _default_frame_templates() -> list[dict[str, Any]]:
        return [
            {
                "id": "tpl_general_cinema",
                "name": "Genel Kamera • Sinematik Masa Çerçevesi",
                "category": "general",
                "matte_mask": False,
                "matte_opacity": 0.92,
                "elements": [
                    {
                        "id": "el_gc_main",
                        "kind": "camera",
                        "label": "",
                        "label_pos": "none",
                        "style": "ornate",
                        "x": 1.5,
                        "y": 2.5,
                        "w": 97,
                        "h": 95,
                    },
                    {
                        "id": "el_gc_badge",
                        "kind": "panel",
                        "label": "GENEL MASA",
                        "label_pos": "center",
                        "style": "thin",
                        "x": 42,
                        "y": 1.2,
                        "w": 16,
                        "h": 4.2,
                    },
                ],
            },
            {
                "id": "tpl_general_split",
                "name": "Genel Kamera • Masa + DM Bölmeli Şema",
                "category": "general",
                "matte_mask": True,
                "matte_opacity": 0.94,
                "elements": [
                    {
                        "id": "el_gs_table",
                        "kind": "camera",
                        "label": "OYUNCU MASASI",
                        "label_pos": "top",
                        "style": "ornate",
                        "x": 2.5,
                        "y": 6,
                        "w": 67,
                        "h": 88,
                    },
                    {
                        "id": "el_gs_dm",
                        "kind": "camera",
                        "label": "DUNGEON MASTER",
                        "label_pos": "top",
                        "style": "double",
                        "x": 71.5,
                        "y": 6,
                        "w": 26,
                        "h": 43,
                    },
                    {
                        "id": "el_gs_side",
                        "kind": "panel",
                        "label": "ZAR & MACERA NOTLARI",
                        "label_pos": "top",
                        "style": "thin",
                        "x": 71.5,
                        "y": 52,
                        "w": 26,
                        "h": 42,
                    },
                ],
            },
            {
                "id": "tpl_player_spotlight",
                "name": "Oyuncu Kamerası • Karakter Vurgulu Spotlight",
                "category": "player",
                "matte_mask": False,
                "matte_opacity": 0.92,
                "elements": [
                    {
                        "id": "el_ps_main",
                        "kind": "camera",
                        "label": "OYUNCU ODAK",
                        "label_pos": "top",
                        "style": "accent",
                        "x": 2,
                        "y": 3.5,
                        "w": 96,
                        "h": 93,
                    }
                ],
            },
            {
                "id": "tpl_player_dual",
                "name": "Oyuncu Kamerası • Odak + Yan Panel Şeması",
                "category": "player",
                "matte_mask": True,
                "matte_opacity": 0.94,
                "elements": [
                    {
                        "id": "el_pd_cam",
                        "kind": "camera",
                        "label": "AKTİF OYUNCU",
                        "label_pos": "top",
                        "style": "accent",
                        "x": 2.5,
                        "y": 6,
                        "w": 70,
                        "h": 88,
                    },
                    {
                        "id": "el_pd_info",
                        "kind": "panel",
                        "label": "KARAKTER & ZAR ALANI",
                        "label_pos": "top",
                        "style": "double",
                        "x": 74.5,
                        "y": 6,
                        "w": 23,
                        "h": 88,
                    },
                ],
            },
            {
                "id": "tpl_none",
                "name": "Çerçevesiz (Sadece Kartlar)",
                "category": "other",
                "matte_mask": False,
                "matte_opacity": 0,
                "elements": [],
            },
        ]

    @staticmethod
    def _default_config() -> dict[str, Any]:
        return {
            "obs": {
                "host": "127.0.0.1",
                "port": 4455,
                "password": "",
                "return_to_wide_on_unfocus": True,
                "wide_scene": "Masa Sahnesi",
                "wide_filter": "Move - Genel Masa",
            },
            "dm_camera": {
                "name": "DM Kamerası",
                "trigger_type": "filter",
                "obs_scene": "Masa Sahnesi",
                "obs_target": "Move - DM",
            },
            "overlay": {"map_mode_corner": "top-right"},
            "cameras": [],
            "characters": [],
            "npcs": [],
            "buttons": [],
        }


# ---------------------------------------------------------------------------
# OBS WebSocket v5 Service (obsws-python)
# ---------------------------------------------------------------------------
class OBSService:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._client: Any = None
        self._conn_params: tuple[str, int, str] | None = None
        self.connected: bool = False
        self.last_error: str = ""

    def _close_locked(self) -> None:
        if self._client is not None:
            try:
                if hasattr(self._client, "disconnect"):
                    self._client.disconnect()
                elif hasattr(self._client, "base_client"):
                    self._client.base_client.ws.close()
            except Exception:
                pass
            self._client = None
        self.connected = False

    def _ensure_client_locked(self, obs_cfg: dict[str, Any]) -> Any:
        if obs is None:
            self.connected = False
            self.last_error = "obsws-python kütüphanesi kurulu değil."
            return None

        params = (
            str(obs_cfg.get("host", "127.0.0.1")).strip() or "127.0.0.1",
            int(obs_cfg.get("port", 4455)),
            str(obs_cfg.get("password", "")),
        )

        if self._client is not None and self._conn_params != params:
            self._close_locked()

        if self._client is None:
            try:
                self._client = obs.ReqClient(
                    host=params[0],
                    port=params[1],
                    password=params[2],
                    timeout=2.5,
                )
                self._conn_params = params
                self.connected = True
                self.last_error = ""
                logger.info("OBS WebSocket bağlantısı kuruldu (%s:%s).", params[0], params[1])
            except Exception as exc:
                self._client = None
                self.connected = False
                self.last_error = str(exc)
                return None

        return self._client

    def reset_connection(self, obs_cfg: dict[str, Any]) -> bool:
        with self._lock:
            self._close_locked()
            cl = self._ensure_client_locked(obs_cfg)
            return cl is not None

    def test_connection(self, host: str, port: int, password: str) -> dict[str, Any]:
        if obs is None:
            return {
                "ok": False,
                "error": "obsws-python yüklü değil. 'pip install -r requirements.txt' çalıştırın.",
            }
        try:
            with obs.ReqClient(
                host=host.strip() or "127.0.0.1",
                port=int(port),
                password=password,
                timeout=3.0,
            ) as cl:
                ver = cl.get_version()
                scene_resp = cl.get_scene_list()
                scenes = [
                    s.get("sceneName", "")
                    for s in reversed(getattr(scene_resp, "scenes", []) or [])
                    if isinstance(s, dict) and s.get("sceneName")
                ]
                current_scene = getattr(scene_resp, "current_program_scene_name", "")
                with self._lock:
                    self.connected = True
                    self.last_error = ""
                return {
                    "ok": True,
                    "obs_version": getattr(ver, "obs_version", "Bilinmiyor"),
                    "ws_version": getattr(ver, "obs_web_socket_version", "5.x"),
                    "current_scene": current_scene,
                    "scenes": scenes,
                }
        except Exception as exc:
            with self._lock:
                self.connected = False
                self.last_error = str(exc)
            return {"ok": False, "error": str(exc)}

    def inspect_resources(self, obs_cfg: dict[str, Any]) -> dict[str, Any]:
        """Ayarlar panelindeki otomatik tamamlama (autocomplete) için sahne ve filtreleri listeler."""
        with self._lock:
            cl = self._ensure_client_locked(obs_cfg)
            if cl is None:
                return {"ok": False, "scenes": [], "filters": [], "error": self.last_error}
            try:
                scene_resp = cl.get_scene_list()
                scenes = [
                    s.get("sceneName", "")
                    for s in reversed(getattr(scene_resp, "scenes", []) or [])
                    if isinstance(s, dict) and s.get("sceneName")
                ]
                filters: list[str] = []
                for sc in scenes:
                    try:
                        f_resp = cl.get_source_filter_list(sc)
                        for f_item in getattr(f_resp, "filters", []) or []:
                            fname = f_item.get("filterName") if isinstance(f_item, dict) else None
                            if fname and fname not in filters:
                                filters.append(fname)
                    except Exception:
                        continue
                inputs: list[str] = []
                try:
                    in_resp = cl.get_input_list()
                    for inp in getattr(in_resp, "inputs", []) or []:
                        if isinstance(inp, dict) and inp.get("inputName"):
                            iname = str(inp.get("inputName", "")).strip()
                            if iname and iname not in inputs:
                                inputs.append(iname)
                except Exception:
                    pass
                return {"ok": True, "scenes": scenes, "filters": filters, "inputs": inputs}
            except Exception as exc:
                self.last_error = str(exc)
                self._close_locked()
                return {"ok": False, "scenes": [], "filters": [], "error": str(exc)}

    def trigger_target(
        self,
        obs_cfg: dict[str, Any],
        trigger_type: str,
        obs_scene: str = "",
        obs_target: str = "",
        fallback_source: str = "",
    ) -> tuple[bool, str]:
        """OBS'te Move Source filtresini veya Sahne geçişini güvenli şekilde tetikler."""
        obs_scene = (obs_scene or "").strip()
        obs_target = (obs_target or "").strip()
        fallback_source = (fallback_source or "").strip()

        if not obs_scene and not obs_target:
            return False, "OBS hedef adı tanımlanmamış."

        with self._lock:
            cl = self._ensure_client_locked(obs_cfg)
            if cl is None:
                return False, self.last_error or "OBS bağlantısı kurulamadı."

            try:
                # "SahneAdı::FiltreAdı" kısayol yazımını destekle
                if "::" in obs_target:
                    explicit_scene, explicit_filter = [p.strip() for p in obs_target.split("::", 1)]
                    obs_scene = explicit_scene or obs_scene
                    obs_target = explicit_filter
                    trigger_type = "filter"

                if trigger_type == "scene":
                    # Önce OBS'teki gerçek sahne listesini kontrol et;
                    # obs_target içinde eski bir filtre adı ("Move - ...") kalmışsa obs_scene kullan!
                    existing_scenes: set[str] = set()
                    try:
                        sc_resp = cl.get_scene_list()
                        existing_scenes = {
                            str(s.get("sceneName", "")).strip()
                            for s in (getattr(sc_resp, "scenes", []) or [])
                            if isinstance(s, dict)
                        }
                    except Exception:
                        pass

                    if obs_target and obs_target in existing_scenes:
                        scene_to_set = obs_target
                    elif obs_scene and (not existing_scenes or obs_scene in existing_scenes):
                        scene_to_set = obs_scene
                    else:
                        scene_to_set = obs_scene or obs_target

                    cl.set_current_program_scene(scene_to_set)
                    return True, f"Sahne: {scene_to_set}"

                # Varsayılan: Move Source / Efekt Filtresi tetikleme
                if obs_scene:
                    try:
                        curr = cl.get_current_program_scene()
                        curr_name = getattr(
                            curr,
                            "current_program_scene_name",
                            getattr(curr, "scene_name", ""),
                        )
                        if curr_name != obs_scene:
                            cl.set_current_program_scene(obs_scene)
                    except Exception as scene_exc:
                        logger.debug("Sahne kontrolü atlandı (%s): %s", obs_scene, scene_exc)

                if not obs_target:
                    return True, f"Sahne: {obs_scene}"

                candidates = [c for c in (obs_scene, fallback_source) if c]
                if not candidates:
                    return False, "Filtrenin bağlı olduğu OBS sahnesi/kaynağı belirtilmemiş."

                last_filter_err = ""
                for parent_name in candidates:
                    try:
                        f_info = cl.get_source_filter(parent_name, obs_target)
                        if getattr(f_info, "filter_enabled", False):
                            # Filtre zaten açık kalmışsa yeniden tetiklenmesi için kapat-aç yap
                            cl.set_source_filter_enabled(parent_name, obs_target, False)
                        cl.set_source_filter_enabled(parent_name, obs_target, True)
                        return True, f"Filtre: {parent_name} -> {obs_target}"
                    except Exception as f_exc:
                        last_filter_err = str(f_exc)
                        continue

                # Eğer filtre bulunamadıysa ve kullanıcı sahne adını filtre kutusuna yazdıysa sahne geçişi dene
                try:
                    cl.set_current_program_scene(obs_target)
                    return True, f"Sahne (yedek): {obs_target}"
                except Exception:
                    pass

                return False, last_filter_err or f"Filtre bulunamadı: {obs_target}"

            except Exception as exc:
                self.last_error = str(exc)
                self._close_locked()
                logger.warning("OBS komutu başarısız oldu: %s", exc)
                return False, str(exc)

    @staticmethod
    def _raw_req(cl: Any, req_name: str, payload: dict[str, Any]) -> Any:
        if hasattr(cl, "send"):
            return cl.send(req_name, payload)
        if hasattr(cl, "base_client") and hasattr(cl.base_client, "req"):
            return cl.base_client.req(req_name, payload)
        raise RuntimeError("obsws-python sürümü raw istek desteklemiyor.")

    def _ensure_overlay_top_in_scene(self, cl: Any, sc_name: str, overlay_name: str = "DnD Overlay") -> None:
        """DnD Overlay kaynağını sahnede görünür yapar ve tüm kameraların en üstüne taşır."""
        try:
            si_resp = cl.get_scene_item_list(sc_name)
            items = [it for it in (getattr(si_resp, "scene_items", []) or []) if isinstance(it, dict)]
            for idx, it in enumerate(items):
                if str(it.get("sourceName", "")).strip() == overlay_name:
                    item_id = it.get("sceneItemId")
                    if item_id is None:
                        return
                    if not it.get("sceneItemEnabled", True):
                        cl.set_scene_item_enabled(sc_name, int(item_id), True)
                    top_index = len(items) - 1
                    if idx != top_index and top_index >= 0:
                        self._raw_req(
                            cl,
                            "SetSceneItemIndex",
                            {
                                "sceneName": sc_name,
                                "sceneItemId": int(item_id),
                                "sceneItemIndex": top_index,
                            },
                        )
                    return
        except Exception as exc:
            logger.debug("Overlay sıra ayarı atlandı (%s): %s", sc_name, exc)

    def sync_overlay_across_existing_scenes(self, cfg: dict[str, Any], refresh_browser: bool = False) -> None:
        """
        Kullanıcının OBS'te açtığı sahnelere (Melih Duru, Sagopa K, Genel Kamera vb.)
        'DnD Overlay' eklenmemişse otomatik ekler, kameraların en üstüne alır ve önbelleğini yeniler.
        """
        obs_cfg = cfg.get("obs", {})
        with self._lock:
            cl = self._ensure_client_locked(obs_cfg)
            if cl is None:
                return
            try:
                sc_resp = cl.get_scene_list()
                existing_scenes = {
                    str(s.get("sceneName", "")).strip()
                    for s in (getattr(sc_resp, "scenes", []) or [])
                    if isinstance(s, dict)
                }
                inp_resp = cl.get_input_list()
                existing_inputs = {
                    str(i.get("inputName", "")).strip()
                    for i in (getattr(inp_resp, "inputs", []) or [])
                    if isinstance(i, dict)
                }

                wanted_scenes: list[str] = []
                for sc in [
                    obs_cfg.get("wide_scene", ""),
                    cfg.get("dm_camera", {}).get("obs_scene", ""),
                    *[v.get("obs_scene", "") for v in cfg.get("views", [])],
                    *[c.get("obs_scene", "") for c in cfg.get("cameras", [])],
                    *[
                        ch.get("obs_target", "")
                        for ch in cfg.get("characters", [])
                        if ch.get("trigger_type") == "scene"
                    ],
                ]:
                    sc_clean = str(sc or "").strip()
                    if sc_clean and sc_clean in existing_scenes and sc_clean not in wanted_scenes:
                        wanted_scenes.append(sc_clean)

                overlay_name = "DnD Overlay"
                overlay_settings = {
                    "url": "http://127.0.0.1:8000/overlay",
                    "width": 1920,
                    "height": 1080,
                }
                overlay_added_to: list[str] = []

                for sc_name in wanted_scenes:
                    si_resp = cl.get_scene_item_list(sc_name)
                    items = getattr(si_resp, "scene_items", []) or []
                    in_scene = any(
                        isinstance(it, dict) and str(it.get("sourceName", "")).strip() == overlay_name
                        for it in items
                    )
                    if not in_scene:
                        if overlay_name not in existing_inputs:
                            try:
                                cl.create_input(sc_name, overlay_name, "browser_source", overlay_settings, True)
                            except Exception:
                                self._raw_req(
                                    cl,
                                    "CreateInput",
                                    {
                                        "sceneName": sc_name,
                                        "inputName": overlay_name,
                                        "inputKind": "browser_source",
                                        "inputSettings": overlay_settings,
                                        "sceneItemEnabled": True,
                                    },
                                )
                            existing_inputs.add(overlay_name)
                        else:
                            try:
                                cl.create_scene_item(sc_name, overlay_name, True)
                            except Exception:
                                self._raw_req(
                                    cl,
                                    "CreateSceneItem",
                                    {"sceneName": sc_name, "sourceName": overlay_name, "sceneItemEnabled": True},
                                )
                    self._ensure_overlay_top_in_scene(cl, sc_name, overlay_name)

                if refresh_browser and overlay_name in existing_inputs:
                    try:
                        self._raw_req(
                            cl,
                            "PressInputPropertiesButton",
                            {"inputName": overlay_name, "propertyName": "refreshnocache"},
                        )
                    except Exception:
                        pass
            except Exception as exc:
                logger.debug("OBS overlay senkronizasyonu atlandı: %s", exc)

    def auto_setup_obs(
        self,
        cfg: dict[str, Any],
        host_override: str | None = None,
        port_override: int | None = None,
        password_override: str | None = None,
    ) -> dict[str, Any]:
        """
        Tek tıkla OBS içinde eksik olan sahneleri (Masa Sahnesi, Masa Sahnesi 1, Harita Sahnesi vb.)
        otomatik oluşturur, varsa mevcut kamerayı ekler ve en üst katmana 1920x1080 'DnD Overlay' yerleştirir.
        """
        if obs is None:
            return {
                "ok": False,
                "error": "obsws-python kütüphanesi kurulu değil. 'pip install -r requirements.txt' çalıştırın.",
            }

        obs_cfg = cfg.get("obs", {})
        host = (host_override if host_override is not None else str(obs_cfg.get("host", "127.0.0.1"))).strip() or "127.0.0.1"
        port = int(port_override if port_override is not None else obs_cfg.get("port", 4455))
        password = password_override if password_override is not None else str(obs_cfg.get("password", ""))

        try:
            with obs.ReqClient(host=host, port=port, password=password, timeout=4.0) as cl:
                # 1. Config'de tanımlı tüm sahne adlarını topla
                wanted_scenes: list[str] = []
                for sc in [
                    obs_cfg.get("wide_scene", ""),
                    cfg.get("dm_camera", {}).get("obs_scene", ""),
                    *[v.get("obs_scene", "") for v in cfg.get("views", [])],
                    *[c.get("obs_scene", "") for c in cfg.get("cameras", [])],
                    *[
                        ch.get("obs_target", "")
                        for ch in cfg.get("characters", [])
                        if ch.get("trigger_type") == "scene" and not str(ch.get("obs_target", "")).startswith("Move -")
                    ],
                ]:
                    sc_clean = str(sc or "").strip()
                    if sc_clean and sc_clean not in wanted_scenes:
                        wanted_scenes.append(sc_clean)

                if not wanted_scenes:
                    wanted_scenes = ["Masa Sahnesi", "Harita Sahnesi"]

                # 2. Mevcut sahneleri al, olmayanları oluştur
                sc_resp = cl.get_scene_list()
                existing_scenes = {
                    str(s.get("sceneName", "")).strip()
                    for s in (getattr(sc_resp, "scenes", []) or [])
                    if isinstance(s, dict)
                }

                created_scenes: list[str] = []
                for sc_name in wanted_scenes:
                    if sc_name not in existing_scenes:
                        try:
                            cl.create_scene(sc_name)
                        except Exception:
                            self._raw_req(cl, "CreateScene", {"sceneName": sc_name})
                        existing_scenes.add(sc_name)
                        created_scenes.append(sc_name)

                # 3. OBS'te zaten eklenmiş kamera (dshow_input) ve kaynakları kontrol et
                inp_resp = cl.get_input_list()
                raw_inputs = getattr(inp_resp, "inputs", []) or []
                existing_inputs = {
                    str(i.get("inputName", "")).strip()
                    for i in raw_inputs
                    if isinstance(i, dict)
                }
                existing_cams = [
                    str(i.get("inputName", "")).strip()
                    for i in raw_inputs
                    if isinstance(i, dict) and str(i.get("inputKind", "")) == "dshow_input" and i.get("inputName")
                ]

                overlay_name = "DnD Overlay"
                overlay_settings = {
                    "url": "http://127.0.0.1:8000/overlay",
                    "width": 1920,
                    "height": 1080,
                }
                overlay_added_to: list[str] = []

                # En üst katmana 'DnD Overlay' ekle ve tüm kameraların üstüne taşı
                for sc_name in wanted_scenes:
                    si_resp = cl.get_scene_item_list(sc_name)
                    items = getattr(si_resp, "scene_items", []) or []
                    item_names = {
                        str(it.get("sourceName", "")).strip()
                        for it in items
                        if isinstance(it, dict)
                    }

                    # Sahne boşsa ve OBS'te halihazırda bir kamera varsa alt katmana otomatik ekle
                    if existing_cams and not (item_names & set(existing_cams)):
                        cam_to_link = existing_cams[0]
                        try:
                            cl.create_scene_item(sc_name, cam_to_link, True)
                        except Exception:
                            try:
                                self._raw_req(
                                    cl,
                                    "CreateSceneItem",
                                    {"sceneName": sc_name, "sourceName": cam_to_link, "sceneItemEnabled": True},
                                )
                            except Exception:
                                pass

                    if overlay_name not in item_names:
                        if overlay_name not in existing_inputs:
                            try:
                                cl.create_input(sc_name, overlay_name, "browser_source", overlay_settings, True)
                            except Exception:
                                self._raw_req(
                                    cl,
                                    "CreateInput",
                                    {
                                        "sceneName": sc_name,
                                        "inputName": overlay_name,
                                        "inputKind": "browser_source",
                                        "inputSettings": overlay_settings,
                                        "sceneItemEnabled": True,
                                    },
                                )
                            existing_inputs.add(overlay_name)
                        else:
                            try:
                                cl.create_scene_item(sc_name, overlay_name, True)
                            except Exception:
                                self._raw_req(
                                    cl,
                                    "CreateSceneItem",
                                    {"sceneName": sc_name, "sourceName": overlay_name, "sceneItemEnabled": True},
                                )
                        overlay_added_to.append(sc_name)

                    # 'DnD Overlay' katmanının görünür ve sahnenin EN ÜSTÜNDE (kameraların önünde) olduğundan emin ol
                    self._ensure_overlay_top_in_scene(cl, sc_name, overlay_name)

                # OBS Browser Source önbelleğini otomatik yenile
                try:
                    self._raw_req(
                        cl,
                        "PressInputPropertiesButton",
                        {"inputName": overlay_name, "propertyName": "refreshnocache"},
                    )
                except Exception:
                    pass

                with self._lock:
                    self.connected = True
                    self.last_error = ""

                return {
                    "ok": True,
                    "scenes": wanted_scenes,
                    "created_scenes": created_scenes,
                    "overlay_added_to": overlay_added_to,
                    "linked_camera": existing_cams[0] if existing_cams else "",
                }
        except Exception as exc:
            with self._lock:
                self.connected = False
                self.last_error = str(exc)
            return {"ok": False, "error": str(exc)}

    def get_timestamp(self, obs_cfg: dict[str, Any]) -> tuple[str, str]:
        """
        OBS aktif kayıt veya yayın süresini döndürür (Örn: '01:14:22').
        Kayıt/yayın aktif değilse veya OBS kapalıysa sistem saatini döndürür.
        """
        with self._lock:
            cl = self._ensure_client_locked(obs_cfg)
            if cl is not None:
                try:
                    rec = cl.get_record_status()
                    if getattr(rec, "output_active", False):
                        tc = str(getattr(rec, "output_timecode", "")).split(".")[0]
                        if tc:
                            return tc, "record"
                except Exception:
                    self._close_locked()
                    cl = None

            if cl is not None:
                try:
                    stm = cl.get_stream_status()
                    if getattr(stm, "output_active", False):
                        tc = str(getattr(stm, "output_timecode", "")).split(".")[0]
                        if tc:
                            return tc, "stream"
                except Exception:
                    self._close_locked()

        return datetime.now().strftime("%H:%M:%S"), "clock"


# ---------------------------------------------------------------------------
# Runtime State & WebSocket Connection Manager
# ---------------------------------------------------------------------------
class SpotlightHub:
    def __init__(self, store: ConfigStore, obs_service: OBSService) -> None:
        self.store = store
        self.obs = obs_service
        self.clients: set[WebSocket] = set()
        self.active_view_id: str | None = None
        self.active_character_id: str | None = None
        self.last_character_id: str | None = None
        self.active_npc: dict[str, Any] | None = None
        self.camera_context: str = "table"
        self.active_scene_key: str = "cam_table"
        self.map_mode: bool = False
        self.frame_override_id: str = ""
        self.death_saves: dict[str, dict[str, Any]] = {}

    def _find_view(self, cfg: dict[str, Any], view_id: str | None) -> dict[str, Any] | None:
        if not view_id:
            return None
        for v in cfg.get("views", []):
            if v.get("id") == view_id:
                return copy.deepcopy(v)
        return None

    def _find_view_by_category(self, cfg: dict[str, Any], category: str) -> dict[str, Any] | None:
        for v in cfg.get("views", []):
            if v.get("category") == category:
                return copy.deepcopy(v)
        return None

    def _find_character(self, cfg: dict[str, Any], char_id: str | None) -> dict[str, Any] | None:
        if not char_id:
            return None
        for ch in cfg.get("characters", []):
            if ch.get("id") == char_id:
                return copy.deepcopy(ch)
        return None

    def _find_camera(self, cfg: dict[str, Any], cam_id: str | None) -> dict[str, Any] | None:
        if not cam_id:
            return None
        for cam in cfg.get("cameras", []):
            if cam.get("id") == cam_id:
                return copy.deepcopy(cam)
        return None

    def _find_npc(self, cfg: dict[str, Any], npc_id: str | None) -> dict[str, Any] | None:
        if not npc_id:
            return None
        for npc in cfg.get("npcs", []):
            if npc.get("id") == npc_id:
                return copy.deepcopy(npc)
        return None

    def target_death_save_id(self, cfg: dict[str, Any]) -> str:
        if self.active_character_id and self._find_character(cfg, self.active_character_id):
            return self.active_character_id
        if self.last_character_id and self._find_character(cfg, self.last_character_id):
            return self.last_character_id
        chars = cfg.get("characters", [])
        if chars:
            return str(chars[0].get("id", "_default"))
        return "_default"

    def get_death_save_entry(self, char_id: str) -> dict[str, Any]:
        if char_id not in self.death_saves:
            self.death_saves[char_id] = {
                "successes": 0,
                "failures": 0,
                "visible": False,
            }
        return self.death_saves[char_id]

    def reconcile_with_config(self, cfg: dict[str, Any]) -> None:
        """Ayarlar güncellendiğinde silinen veya düzenlenen aktif varlıkları senkronize eder."""
        if self.active_character_id and not self._find_character(cfg, self.active_character_id):
            self.active_character_id = None
        if self.last_character_id and not self._find_character(cfg, self.last_character_id):
            self.last_character_id = None
        if self.active_npc and not self.active_npc.get("is_instant"):
            updated_npc = self._find_npc(cfg, self.active_npc.get("id"))
            if updated_npc:
                self.active_npc = {**updated_npc, "is_instant": False}
            else:
                self.active_npc = None

    def _resolve_active_frame(self, cfg: dict[str, Any]) -> tuple[dict[str, Any] | None, str]:
        templates = cfg.get("frame_templates", [])
        by_id = {str(t.get("id", "")): t for t in templates if isinstance(t, dict)}
        fa = cfg.get("frame_assignments", {})
        cam_map_assign = fa.get("cameras") if isinstance(fa.get("cameras"), dict) else {}
        char_map_assign = fa.get("characters") if isinstance(fa.get("characters"), dict) else {}

        def get_tpl(tid: Any) -> dict[str, Any] | None:
            s = str(tid or "").strip()
            return copy.deepcopy(by_id[s]) if s and s in by_id else None

        # 1. Manuel geçici seçim varsa
        if self.frame_override_id and self.frame_override_id in by_id:
            return copy.deepcopy(by_id[self.frame_override_id]), "manual"

        # 1.5 Aktif Görünüm (View) kendi çerçevesini tanımlamışsa doğrudan onu kullan
        active_view = self._find_view(cfg, self.active_view_id)
        if active_view:
            # Eğer oyuncu görünümündeyken farklı bir karakter seçildiyse ve o karakterin özel şablonu varsa öncelik ver
            if self.active_character_id:
                ch_tpl = get_tpl(char_map_assign.get(self.active_character_id))
                if ch_tpl is not None:
                    return ch_tpl, f"character:{self.active_character_id}"
            vw_tpl = get_tpl(active_view.get("frame_template_id"))
            if vw_tpl is not None:
                return vw_tpl, f"view:{active_view['id']}"

        # 2. Harita Modu aktifse: önce o harita kamerasının özel şablonuna, yoksa 'map' varsayılanına bak
        if self.map_mode:
            if self.active_scene_key and self.active_scene_key in cam_map_assign:
                custom_map_tpl = get_tpl(cam_map_assign.get(self.active_scene_key))
                if custom_map_tpl is not None:
                    return custom_map_tpl, f"camera:{self.active_scene_key}"
            return get_tpl(fa.get("map", "tpl_none")), "map"

        # 3. Bir Oyuncu (Karakter Spotlight) aktifse:
        #    Öncelik 1: Oyuncuya özel seçilen şablon (Örn: A oyuncusu -> K şablonu, B oyuncusu -> L şablonu)
        #    Öncelik 2: Oyuncunun bağlı olduğu kameranın şablonu
        #    Öncelik 3: Genel 'Oyuncu Kamerası' varsayılan şablonu
        if self.active_character_id:
            ch_tpl = get_tpl(char_map_assign.get(self.active_character_id))
            if ch_tpl is not None:
                return ch_tpl, f"character:{self.active_character_id}"

            ch_obj = self._find_character(cfg, self.active_character_id)
            linked_cam_id = str(ch_obj.get("camera_id", "")) if ch_obj else ""
            if linked_cam_id:
                cam_tpl = get_tpl(cam_map_assign.get(linked_cam_id))
                if cam_tpl is not None:
                    return cam_tpl, f"camera:{linked_cam_id}"

            return get_tpl(fa.get("player", "tpl_player_spotlight")), "player"

        # 4. DM Kamerası aktifse
        if self.camera_context == "dm" or self.active_scene_key == "dm":
            dm_tpl = get_tpl(fa.get("dm"))
            if dm_tpl is not None:
                return dm_tpl, "dm"
            return get_tpl(fa.get("general", "tpl_general_cinema")), "general"

        # 5. Doğrudan bir Kamera butonu seçilmişse: önce kamera bazlı şablona bak
        active_cam_id = ""
        if self.camera_context.startswith("camera:"):
            active_cam_id = self.camera_context.split(":", 1)[1]
        elif self.active_scene_key and self._find_camera(cfg, self.active_scene_key):
            active_cam_id = self.active_scene_key

        if active_cam_id:
            cam_tpl = get_tpl(cam_map_assign.get(active_cam_id))
            if cam_tpl is not None:
                return cam_tpl, f"camera:{active_cam_id}"
            if active_cam_id != "cam_table":
                return get_tpl(fa.get("player", "tpl_player_spotlight")), "player"

        return get_tpl(fa.get("general", "tpl_general_cinema")), "general"

    def snapshot_state(self) -> dict[str, Any]:
        cfg = self.store.get()
        active_char = self._find_character(cfg, self.active_character_id)
        active_view = self._find_view(cfg, self.active_view_id)
        ds_char_id = self.target_death_save_id(cfg)
        ds_char = self._find_character(cfg, ds_char_id)
        ds_entry = copy.deepcopy(self.get_death_save_entry(ds_char_id))
        active_frame, frame_role = self._resolve_active_frame(cfg)

        return {
            "active_view_id": self.active_view_id,
            "active_view": active_view,
            "active_character_id": self.active_character_id,
            "active_character": active_char,
            "active_npc": copy.deepcopy(self.active_npc),
            "characters": cfg.get("characters", []),
            "npcs": cfg.get("npcs", []),
            "camera_context": self.camera_context,
            "active_scene_key": self.active_scene_key,
            "map_mode": self.map_mode,
            "map_mode_corner": cfg.get("overlay", {}).get("map_mode_corner", "top-right"),
            "sfx_enabled": bool(cfg.get("overlay", {}).get("sfx_enabled", True)),
            "sfx_volume": float(cfg.get("overlay", {}).get("sfx_volume", 0.65)),
            "active_frame": active_frame,
            "active_frame_role": frame_role,
            "frame_override_id": self.frame_override_id,
            "death_saves_target": {
                "character_id": ds_char_id,
                "character_name": ds_char.get("name") if ds_char else "Odaktaki Karakter",
                "accent_color": ds_char.get("accent_color", "#C8A96A") if ds_char else "#C8A96A",
                **ds_entry,
            },
            "death_saves_all": copy.deepcopy(self.death_saves),
            "obs_connected": self.obs.connected,
            "obs_last_error": self.obs.last_error,
        }

    async def connect_ws(self, ws: WebSocket) -> None:
        await ws.accept()
        self.clients.add(ws)
        await ws.send_json(
            {
                "type": "init",
                "config": self.store.get(),
                "state": self.snapshot_state(),
            }
        )

    def disconnect_ws(self, ws: WebSocket) -> None:
        self.clients.discard(ws)

    async def broadcast(self, payload: dict[str, Any]) -> None:
        if not self.clients:
            return
        stale: list[WebSocket] = []
        for ws in list(self.clients):
            try:
                await ws.send_json(payload)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.clients.discard(ws)

    async def broadcast_state(self) -> None:
        await self.broadcast({"type": "state_updated", "state": self.snapshot_state()})

    async def broadcast_config(self) -> None:
        cfg = self.store.get()
        self.reconcile_with_config(cfg)
        await self.broadcast(
            {
                "type": "config_updated",
                "config": cfg,
                "state": self.snapshot_state(),
            }
        )

    async def append_clip_log(self, label: str, subject: str = "") -> tuple[str, str]:
        cfg = self.store.get()
        timestamp, source = await asyncio.to_thread(self.obs.get_timestamp, cfg["obs"])
        clean_label = label.strip() or "KLİP"
        clean_subject = subject.strip()
        line = (
            f"[{timestamp}] {clean_label} - {clean_subject}"
            if clean_subject
            else f"[{timestamp}] {clean_label}"
        )
        with CLIPS_LOG_PATH.open("a", encoding="utf-8") as fh:
            fh.write(line + "\n")
        logger.info("Klip kaydedildi (%s): %s", source, line)
        return line, timestamp

    def _current_subject_name(self, cfg: dict[str, Any]) -> str:
        ch = self._find_character(cfg, self.active_character_id)
        if ch and ch.get("name"):
            return str(ch["name"])
        if self.active_npc and self.active_npc.get("name"):
            return str(self.active_npc["name"])
        return ""

    async def handle_action(self, action: str, params: dict[str, Any]) -> dict[str, Any]:
        cfg = self.store.get()
        obs_cfg = cfg["obs"]

        # 0. Birleşik Görünüm / Kamera Seçimi (Yeni Liste Sistemi)
        if action == "view_select":
            view_id = str(params.get("view_id", "")).strip()
            vw = self._find_view(cfg, view_id)
            if not vw:
                raise HTTPException(status_code=404, detail="Görünüm bulunamadı.")

            cat = vw.get("category", "general")
            self.active_view_id = view_id
            self.active_scene_key = view_id
            self.frame_override_id = ""
            self.map_mode = cat == "map"

            if cat == "general":
                self.camera_context = "table"
                self.active_character_id = None
                self.active_npc = None
            elif cat == "map":
                self.camera_context = "map"
            elif cat == "npc_dm":
                self.camera_context = "dm"
                self.active_character_id = None
            else:
                self.camera_context = f"camera:{view_id}"
                linked_ch = str(vw.get("character_id", "")).strip()
                if linked_ch and self._find_character(cfg, linked_ch):
                    self.active_character_id = linked_ch
                    self.last_character_id = linked_ch
                    self.active_npc = None

            obs_ok, obs_msg = await asyncio.to_thread(
                self.obs.trigger_target,
                obs_cfg,
                vw.get("trigger_type", "scene"),
                vw.get("obs_scene", ""),
                vw.get("obs_target", ""),
                vw.get("obs_source", ""),
            )
            await self.broadcast_state()
            if not obs_ok and (vw.get("obs_scene") or vw.get("obs_target")):
                await self.broadcast({"type": "error", "detail": f"OBS: {obs_msg}"})
            return {"ok": True, "view": vw["name"], "obs_ok": obs_ok}

        # 1. Karakter Spotlight (Aç / Kapat toggle + Görünüm / OBS Geçişi)
        if action == "character_spotlight":
            char_id = str(params.get("character_id", "")).strip()
            char = self._find_character(cfg, char_id)
            if not char:
                raise HTTPException(status_code=404, detail="Karakter bulunamadı.")

            # Aynı karaktere tekrar basıldığında kartı gizle
            if self.active_character_id == char_id:
                self.active_character_id = None
                if obs_cfg.get("return_to_wide_on_unfocus", True) and not self.map_mode:
                    gen_view = self._find_view_by_category(cfg, "general")
                    if gen_view:
                        self.active_view_id = gen_view["id"]
                        self.active_scene_key = gen_view["id"]
                        await asyncio.to_thread(
                            self.obs.trigger_target,
                            obs_cfg,
                            gen_view.get("trigger_type", "scene"),
                            gen_view.get("obs_scene", ""),
                            gen_view.get("obs_target", ""),
                            gen_view.get("obs_source", ""),
                        )
                    else:
                        wide_cam = self._find_camera(cfg, "cam_table")
                        wide_scene = obs_cfg.get("wide_scene", "")
                        if wide_cam and wide_cam.get("obs_scene") and wide_scene == "Masa Sahnesi":
                            wide_scene = wide_cam.get("obs_scene", wide_scene)
                        wide_filter = obs_cfg.get("wide_filter", "")
                        t_type = "filter" if wide_filter else "scene"
                        t_target = wide_filter or wide_scene
                        if t_target:
                            await asyncio.to_thread(
                                self.obs.trigger_target,
                                obs_cfg,
                                t_type,
                                wide_scene,
                                t_target,
                            )
                        self.active_scene_key = "cam_table"
                    self.camera_context = "table"
                await self.broadcast_state()
                return {"ok": True, "toggled": "off"}

            # Yeni karakteri odakla (Önce bu karaktere bağlı bir View var mı bak)
            self.active_character_id = char_id
            self.last_character_id = char_id
            self.active_npc = None
            self.frame_override_id = ""

            matched_view = None
            for v in cfg.get("views", []):
                if v.get("character_id") == char_id:
                    matched_view = v
                    break
            if not matched_view and char.get("camera_id"):
                matched_view = self._find_view(cfg, char.get("camera_id"))

            if matched_view:
                self.active_view_id = matched_view["id"]
                obs_scene = matched_view.get("obs_scene", "")
                obs_source = matched_view.get("obs_source", "")
                t_type = char.get("trigger_type") or matched_view.get("trigger_type", "scene")
                t_target = char.get("obs_target") or matched_view.get("obs_target", "")
                is_map_cam = matched_view.get("category") == "map"
            else:
                cam = self._find_camera(cfg, char.get("camera_id"))
                obs_scene = cam.get("obs_scene", "") if cam else obs_cfg.get("wide_scene", "")
                obs_source = cam.get("obs_source", "") if cam else ""
                t_type = char.get("trigger_type", "scene")
                t_target = char.get("obs_target", "")
                is_map_cam = bool(cam.get("is_map", False)) if cam else False

            self.map_mode = is_map_cam
            self.camera_context = f"character:{char_id}"
            self.active_scene_key = self.active_view_id or f"char:{char_id}"

            obs_ok, obs_msg = await asyncio.to_thread(
                self.obs.trigger_target,
                obs_cfg,
                t_type,
                obs_scene,
                t_target,
                obs_source,
            )
            await self.broadcast_state()
            if not obs_ok and (obs_scene or t_target):
                await self.broadcast({"type": "error", "detail": f"OBS: {obs_msg}"})
            return {"ok": True, "toggled": "on", "character": char["name"], "obs_ok": obs_ok, "obs_msg": obs_msg}

        # 2. Kamera / Sahne Geçişi (Genel Masa, Harita Modu, DM Kamerası veya Özel)
        if action == "camera_scene":
            source_mode = str(params.get("source_mode", "camera"))
            clear_cards = bool(params.get("clear_cards", False))

            if source_mode == "dm":
                dm_cfg = cfg.get("dm_camera", {})
                trigger_type = dm_cfg.get("trigger_type", "filter")
                obs_scene = dm_cfg.get("obs_scene", "")
                obs_target = dm_cfg.get("obs_target", "")
                obs_source = ""
                is_map = bool(params.get("map_mode", False))
                self.camera_context = "dm"
                self.active_scene_key = "dm"
            elif source_mode == "custom":
                trigger_type = str(params.get("trigger_type", "scene"))
                obs_scene = str(params.get("obs_scene", ""))
                obs_target = str(params.get("obs_target", ""))
                obs_source = ""
                is_map = bool(params.get("map_mode", False))
                self.camera_context = "map" if is_map else f"custom:{obs_target or obs_scene}"
                self.active_scene_key = f"custom:{obs_target or obs_scene}"
            else:
                cam_id = str(params.get("camera_id", ""))
                cam = self._find_camera(cfg, cam_id)
                if not cam:
                    raise HTTPException(status_code=404, detail="Kamera bulunamadı.")
                trigger_type = cam.get("trigger_type", "filter")
                obs_scene = cam.get("obs_scene", "")
                obs_target = cam.get("obs_target", "")
                obs_source = cam.get("obs_source", "")
                is_map = bool(params.get("map_mode", cam.get("is_map", False)))
                self.camera_context = "map" if is_map else ("table" if cam_id == "cam_table" else f"camera:{cam_id}")
                self.active_scene_key = cam_id

            self.map_mode = is_map
            if clear_cards:
                self.active_character_id = None
                self.active_npc = None

            obs_ok, obs_msg = await asyncio.to_thread(
                self.obs.trigger_target,
                obs_cfg,
                trigger_type,
                obs_scene,
                obs_target,
                obs_source,
            )
            await self.broadcast_state()
            if not obs_ok:
                await self.broadcast({"type": "error", "detail": f"OBS: {obs_msg}"})
            return {"ok": True, "map_mode": self.map_mode, "obs_ok": obs_ok, "obs_msg": obs_msg}

        # 3. NPC Seçimi & Anlık NPC / Mekan Gösterimi
        # Kural: Sistemde 'npc_dm' türünde bir Görünüm tanımlıysa otomatik ona geçer; yoksa mevcut kamera üzerinde gösterir.
        if action == "npc_select":
            npc_id = str(params.get("npc_id", "")).strip()
            npc = self._find_npc(cfg, npc_id)
            if not npc:
                raise HTTPException(status_code=404, detail="NPC bulunamadı.")

            if (
                self.active_npc
                and not self.active_npc.get("is_instant")
                and self.active_npc.get("id") == npc_id
            ):
                self.active_npc = None
                await self.broadcast_state()
                return {"ok": True, "toggled": "off"}

            self.active_character_id = None
            self.active_npc = {**npc, "is_instant": False}

            npc_view = self._find_view_by_category(cfg, "npc_dm")
            camera_triggered = False
            if npc_view:
                already_on_npc_view = self.active_view_id == npc_view["id"]
                self.active_view_id = npc_view["id"]
                self.active_scene_key = npc_view["id"]
                self.camera_context = "dm"
                self.map_mode = False
                if not already_on_npc_view:
                    camera_triggered = True
                    await asyncio.to_thread(
                        self.obs.trigger_target,
                        obs_cfg,
                        npc_view.get("trigger_type", "scene"),
                        npc_view.get("obs_scene", ""),
                        npc_view.get("obs_target", ""),
                        npc_view.get("obs_source", ""),
                    )

            await self.broadcast_state()
            return {"ok": True, "toggled": "on", "camera_triggered": camera_triggered}

        if action == "npc_instant":
            raw_text = str(params.get("text", "")).strip()
            explicit_title = str(params.get("title", "")).strip()
            if not raw_text:
                raise HTTPException(status_code=400, detail="Anlık NPC veya mekan adı boş olamaz.")

            name = raw_text
            title = explicit_title
            if not title:
                for sep in (" — ", " - ", " | "):
                    if sep in raw_text:
                        parts = raw_text.split(sep, 1)
                        name, title = parts[0].strip(), parts[1].strip()
                        break

            self.active_character_id = None
            self.active_npc = {
                "id": "__instant__",
                "name": name,
                "title": title,
                "accent_color": str(params.get("accent_color", "#C8A96A")),
                "portrait_url": "",
                "hp_visibility": "hidden",
                "is_instant": True,
            }

            npc_view = self._find_view_by_category(cfg, "npc_dm")
            camera_triggered = False
            if npc_view and self.active_view_id != npc_view["id"]:
                self.active_view_id = npc_view["id"]
                self.active_scene_key = npc_view["id"]
                self.camera_context = "dm"
                self.map_mode = False
                camera_triggered = True
                await asyncio.to_thread(
                    self.obs.trigger_target,
                    obs_cfg,
                    npc_view.get("trigger_type", "scene"),
                    npc_view.get("obs_scene", ""),
                    npc_view.get("obs_target", ""),
                    npc_view.get("obs_source", ""),
                )

            await self.broadcast_state()
            return {"ok": True, "camera_triggered": camera_triggered}

        if action == "npc_hide":
            self.active_npc = None
            await self.broadcast_state()
            return {"ok": True}

        # 3.5 Can Barı (HP / Hasar / İyileştirme / Temp HP) & Durum Yönetimi
        if action == "hp_update":
            entity_type = str(params.get("entity_type", "character"))
            entity_id = str(params.get("entity_id", "")).strip()
            mode = str(params.get("mode", "damage"))
            amount = int(params.get("amount", 0))

            collection = cfg.get("npcs", []) if entity_type == "npc" else cfg.get("characters", [])
            target = next((item for item in collection if item.get("id") == entity_id), None)
            if not target:
                raise HTTPException(status_code=404, detail="Hedef karakter/NPC bulunamadı.")

            hp_max = max(1, int(target.get("hp_max", 30)))
            hp_cur = int(target.get("hp_current", hp_max))
            hp_tmp = max(0, int(target.get("hp_temp", 0)))
            event_kind = "neutral"

            if mode == "damage":
                dmg = max(0, amount)
                if hp_tmp >= dmg:
                    hp_tmp -= dmg
                else:
                    rem = dmg - hp_tmp
                    hp_tmp = 0
                    hp_cur = max(0, hp_cur - rem)
                event_kind = "damage"
            elif mode == "heal":
                hp_cur = min(hp_max, hp_cur + max(0, amount))
                event_kind = "heal"
            elif mode == "set_hp":
                hp_cur = max(0, min(hp_max, amount))
            elif mode == "set_temp":
                hp_tmp = max(0, amount)
                event_kind = "temp"
            elif mode == "full_heal":
                hp_cur = hp_max
                event_kind = "heal"

            target["hp_current"] = hp_cur
            target["hp_temp"] = hp_tmp

            # Karakter 0 HP'ye düşünce Death Saves otomatik açılır; iyileşince sıfırlanıp kapanır
            if entity_type == "character":
                ds_entry = self.get_death_save_entry(entity_id)
                if hp_cur == 0:
                    ds_entry["visible"] = True
                elif hp_cur > 0 and (ds_entry["visible"] or ds_entry["successes"] or ds_entry["failures"]):
                    ds_entry["successes"] = 0
                    ds_entry["failures"] = 0
                    ds_entry["visible"] = False

            config_store.save(cfg)
            if entity_type == "npc" and self.active_npc and self.active_npc.get("id") == entity_id:
                self.active_npc = {**target, "is_instant": False}

            await self.broadcast(
                {
                    "type": "hp_event",
                    "entity_type": entity_type,
                    "entity_id": entity_id,
                    "kind": event_kind,
                    "amount": amount,
                }
            )
            await self.broadcast_config()
            return {"ok": True, "hp_current": hp_cur, "hp_max": hp_max, "hp_temp": hp_tmp}

        if action == "condition_toggle":
            char_id = str(params.get("character_id", "")).strip()
            cond = str(params.get("condition", "")).strip()
            target = next((c for c in cfg.get("characters", []) if c.get("id") == char_id), None)
            if not target or not cond:
                raise HTTPException(status_code=400, detail="Geçersiz karakter veya durum.")
            conds = list(target.get("conditions", []))
            if cond in conds:
                conds.remove(cond)
            else:
                conds.append(cond)
            target["conditions"] = conds
            config_store.save(cfg)
            await self.broadcast_config()
            return {"ok": True, "conditions": conds}

        # 4. d20 Zar + Affinity (Bonus/Eksi) Animasyonu & Aralık Bazlı Efekt + Klip Logu
        if action == "dice_roll":
            natural = max(1, min(20, int(params.get("natural", 20))))
            affinity = int(params.get("affinity", 0))
            total = natural + affinity
            subject = str(params.get("actor_name", "")).strip() or self._current_subject_name(cfg)

            # NAT 1 / NAT 20 kuralı HER ZAMAN doğal zar üzerinden belirlenir;
            # diğer aralıklar (2-7, 8-13, 14-19+) toplam sonuca göre belirlenir.
            if natural == 20:
                tier = "nat20"
            elif natural == 1:
                tier = "nat1"
            elif total <= 7:
                tier = "low"
            elif total <= 13:
                tier = "mid"
            else:
                tier = "high"

            accent = "#C8A96A"
            ch = self._find_character(cfg, self.active_character_id)
            if ch and ch.get("accent_color"):
                accent = str(ch["accent_color"])
            elif self.active_npc and self.active_npc.get("accent_color"):
                accent = str(self.active_npc["accent_color"])

            log_line = ""
            if tier in ("nat20", "nat1"):
                base_lbl = "NAT 20" if tier == "nat20" else "NAT 1"
                aff_str = f" ({total})" if affinity != 0 else ""
                log_line, _ = await self.append_clip_log(f"{base_lbl}{aff_str}", subject)
                await self.broadcast({"type": "clip_logged", "entry": log_line, "silent_overlay": False})

            await self.broadcast(
                {
                    "type": "dice_roll",
                    "natural": natural,
                    "affinity": affinity,
                    "total": total,
                    "tier": tier,
                    "actor_name": subject,
                    "accent_color": accent,
                }
            )
            return {"ok": True, "natural": natural, "affinity": affinity, "total": total, "tier": tier, "entry": log_line}

        # 4. Zar Efekti + Otomatik Klip Loglama (Nat 20 / Nat 1)
        if action == "dice_effect":
            dice_type = str(params.get("dice_type", "nat20")).lower()
            if dice_type not in ("nat20", "nat1"):
                dice_type = "nat20"

            label = "NAT 20" if dice_type == "nat20" else "NAT 1"
            subject = self._current_subject_name(cfg)
            log_line, ts = await self.append_clip_log(label, subject)

            await self.broadcast(
                {
                    "type": "dice_effect",
                    "dice_type": dice_type,
                    "actor_name": subject,
                    "timestamp": ts,
                }
            )
            await self.broadcast(
                {
                    "type": "clip_logged",
                    "entry": log_line,
                    "silent_overlay": False,
                }
            )
            await self.broadcast_state()
            return {"ok": True, "entry": log_line}

        # 5. Manuel Klip İşaretleyici (Overlay'de hiçbir görsel değişiklik yapmaz)
        if action == "manual_clip":
            note = str(params.get("note", "MANUEL KLİP")).strip() or "MANUEL KLİP"
            subject = self._current_subject_name(cfg)
            log_line, _ = await self.append_clip_log(note, subject)
            await self.broadcast(
                {
                    "type": "clip_logged",
                    "entry": log_line,
                    "silent_overlay": True,
                }
            )
            return {"ok": True, "entry": log_line}

        # 6. Ölüm Kurtarma (Death Saves) Kontrolü
        if action == "death_saves":
            sub = str(params.get("sub_action", "toggle"))
            requested_char = str(params.get("character_id", "")).strip()
            target_id = requested_char or self.target_death_save_id(cfg)
            entry = self.get_death_save_entry(target_id)

            if sub == "toggle":
                entry["visible"] = not entry["visible"]
            elif sub == "show":
                entry["visible"] = True
            elif sub == "hide":
                entry["visible"] = False
            elif sub == "add_success":
                entry["visible"] = True
                entry["successes"] = min(3, int(entry["successes"]) + 1)
            elif sub == "add_failure":
                entry["visible"] = True
                entry["failures"] = min(3, int(entry["failures"]) + 1)
            elif sub == "reset":
                entry["successes"] = 0
                entry["failures"] = 0

            await self.broadcast_state()
            return {"ok": True, "death_saves": entry, "character_id": target_id}

        # 7. Çerçeve Şablonu Seçimi (Otomatik veya Manuel)
        if action == "frame_select":
            tpl_id = str(params.get("template_id", "")).strip()
            self.frame_override_id = tpl_id
            await self.broadcast_state()
            return {"ok": True, "frame_override_id": self.frame_override_id}

        # 8. Ses Efektleri (SFX) Aç/Kapat ve Ses Seviyesi
        if action == "sfx_settings":
            ov = cfg.setdefault("overlay", {})
            if "enabled" in params:
                ov["sfx_enabled"] = bool(params["enabled"])
            if "volume" in params:
                try:
                    ov["sfx_volume"] = max(0.0, min(1.0, float(params["volume"])))
                except (TypeError, ValueError):
                    pass
            config_store.save(cfg)
            await self.broadcast_state()
            return {"ok": True, "sfx_enabled": ov["sfx_enabled"], "sfx_volume": ov["sfx_volume"]}

        # 9. Toplu Can / AoE Hasar / Yarı Hasar / Long Rest
        if action == "hp_bulk_update":
            mode = str(params.get("mode", "damage")).strip().lower()
            amount = max(0, int(params.get("amount", 0)))
            char_ids = params.get("character_ids") or []
            if mode == "long_rest":
                targets = list(cfg.get("characters", []))
            else:
                id_set = {str(x) for x in char_ids}
                targets = [c for c in cfg.get("characters", []) if c.get("id") in id_set]

            if not targets:
                raise HTTPException(status_code=400, detail="Hedef oyuncu seçilmedi.")

            eff_amount = amount // 2 if mode == "half_damage" else amount
            event_kind = "heal" if mode in ("heal", "long_rest") else "damage"
            affected_names: list[str] = []

            for idx, target in enumerate(targets):
                hp_max = max(1, int(target.get("hp_max", 30)))
                hp_cur = int(target.get("hp_current", hp_max))
                hp_tmp = max(0, int(target.get("hp_temp", 0)))

                if mode in ("damage", "half_damage"):
                    dmg = eff_amount
                    if hp_tmp >= dmg:
                        hp_tmp -= dmg
                    else:
                        rem = dmg - hp_tmp
                        hp_tmp = 0
                        hp_cur = max(0, hp_cur - rem)
                elif mode == "heal":
                    hp_cur = min(hp_max, hp_cur + eff_amount)
                elif mode == "long_rest":
                    hp_cur = hp_max
                    hp_tmp = 0
                    target["conditions"] = []

                target["hp_current"] = hp_cur
                target["hp_temp"] = hp_tmp
                affected_names.append(str(target.get("name", "")))

                ds_entry = self.get_death_save_entry(str(target.get("id", "")))
                if hp_cur == 0:
                    ds_entry["visible"] = True
                elif hp_cur > 0 and (ds_entry["visible"] or ds_entry["successes"] or ds_entry["failures"]):
                    ds_entry["successes"] = 0
                    ds_entry["failures"] = 0
                    ds_entry["visible"] = False

                await self.broadcast(
                    {
                        "type": "hp_event",
                        "entity_type": "character",
                        "entity_id": target.get("id"),
                        "kind": event_kind,
                        "amount": hp_max if mode == "long_rest" else eff_amount,
                        "silent_sfx": idx > 0,
                    }
                )

            config_store.save(cfg)
            await self.broadcast_config()
            return {"ok": True, "count": len(targets), "names": affected_names, "amount": eff_amount}

        raise HTTPException(status_code=400, detail=f"Bilinmeyen aksiyon: {action}")


# ---------------------------------------------------------------------------
# FastAPI Lifespan & App Initialization
# ---------------------------------------------------------------------------
config_store = ConfigStore(CONFIG_PATH)
obs_service = OBSService()
hub = SpotlightHub(config_store, obs_service)


async def watch_config_file_loop() -> None:
    """config.json dosyasını izleyerek dış değişiklikleri anında (hot-reload) uygular."""
    while True:
        await asyncio.sleep(0.8)
        if config_store.check_external_change():
            cfg = config_store.get()
            await asyncio.to_thread(obs_service.reset_connection, cfg["obs"])
            await hub.broadcast_config()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    lan_ips = get_lan_ips()
    logger.info("DnD Spotlight Sistemi başlatıldı!")
    for ip in lan_ips:
        logger.info("  Kontrol Paneli (Tablet/Telefon): http://%s:8000/control", ip)
    logger.info("  Ayarlar Paneli:                  http://127.0.0.1:8000/settings")
    logger.info("  OBS Browser Source (Overlay):    http://127.0.0.1:8000/overlay")

    async def initial_obs_probe() -> None:
        cfg = config_store.get()
        connected = await asyncio.to_thread(obs_service.reset_connection, cfg["obs"])
        if connected:
            await asyncio.to_thread(obs_service.sync_overlay_across_existing_scenes, cfg, True)
        await hub.broadcast_state()

    probe_task = asyncio.create_task(initial_obs_probe())
    watcher_task = asyncio.create_task(watch_config_file_loop())
    try:
        yield
    finally:
        probe_task.cancel()
        watcher_task.cancel()
        obs_service._close_locked()


app = FastAPI(
    title="DnD IRL Spotlight & Modular Stream Control",
    version="1.0.0",
    lifespan=lifespan,
)


@app.middleware("http")
async def no_cache_static_middleware(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    return response


app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


def _no_cache_file(path: Path) -> FileResponse:
    return FileResponse(
        str(path),
        headers={"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"},
    )


# ---------------------------------------------------------------------------
# HTML Page Routes
# ---------------------------------------------------------------------------
@app.get("/", include_in_schema=False)
async def root_redirect() -> RedirectResponse:
    return RedirectResponse(url="/control")


@app.get("/control", include_in_schema=False)
async def serve_control() -> FileResponse:
    return _no_cache_file(STATIC_DIR / "control" / "index.html")


@app.get("/settings", include_in_schema=False)
async def serve_settings() -> FileResponse:
    return _no_cache_file(STATIC_DIR / "settings" / "index.html")


@app.get("/overlay", include_in_schema=False)
async def serve_overlay() -> FileResponse:
    return _no_cache_file(STATIC_DIR / "overlay" / "index.html")


@app.get("/frames", include_in_schema=False)
async def serve_frames() -> FileResponse:
    return _no_cache_file(STATIC_DIR / "frames" / "index.html")


# ---------------------------------------------------------------------------
# REST API Endpoints
# ---------------------------------------------------------------------------
@app.get("/api/network-info")
async def api_network_info() -> dict[str, Any]:
    ips = get_lan_ips()
    return {
        "port": 8000,
        "lan_ips": ips,
        "control_urls": [f"http://{ip}:8000/control" for ip in ips],
        "overlay_url": "http://127.0.0.1:8000/overlay",
    }


@app.get("/api/state")
async def api_get_state() -> dict[str, Any]:
    return {"config": config_store.get(), "state": hub.snapshot_state()}


@app.get("/api/config")
async def api_get_config() -> dict[str, Any]:
    return config_store.get()


@app.put("/api/config")
async def api_put_config(new_config: dict[str, Any]) -> dict[str, Any]:
    old_obs = config_store.get().get("obs", {})
    saved = config_store.save(new_config)
    new_obs = saved.get("obs", {})
    if (
        old_obs.get("host") != new_obs.get("host")
        or old_obs.get("port") != new_obs.get("port")
        or old_obs.get("password") != new_obs.get("password")
    ):
        await asyncio.to_thread(obs_service.reset_connection, new_obs)
    await asyncio.to_thread(obs_service.sync_overlay_across_existing_scenes, saved, False)
    await hub.broadcast_config()
    return {"ok": True, "config": saved}


@app.put("/api/buttons")
async def api_put_buttons(payload: dict[str, Any]) -> dict[str, Any]:
    buttons = payload.get("buttons")
    if not isinstance(buttons, list):
        raise HTTPException(status_code=400, detail="'buttons' listesi gereklidir.")
    cfg = config_store.get()
    cfg["buttons"] = buttons
    saved = config_store.save(cfg)
    await hub.broadcast_config()
    return {"ok": True, "buttons": saved["buttons"]}


@app.put("/api/frames")
async def api_put_frames(payload: dict[str, Any]) -> dict[str, Any]:
    cfg = config_store.get()
    if isinstance(payload.get("frame_templates"), list):
        cfg["frame_templates"] = payload["frame_templates"]
    if isinstance(payload.get("frame_assignments"), dict):
        cfg["frame_assignments"] = payload["frame_assignments"]
    saved = config_store.save(cfg)
    await asyncio.to_thread(obs_service.sync_overlay_across_existing_scenes, saved, True)
    await hub.broadcast_config()
    return {
        "ok": True,
        "frame_templates": saved["frame_templates"],
        "frame_assignments": saved["frame_assignments"],
    }


@app.post("/api/upload-image")
@app.post("/api/frames/upload-bg")
async def api_upload_image(payload: dict[str, Any]) -> dict[str, Any]:
    """Harici kütüphane gerektirmeden base64 görsel yükleyip static/uploads/ altına kaydeder."""
    data_url = str(payload.get("data_url", "")).strip()
    prefix = str(payload.get("prefix", "img")).strip().lower()
    if prefix not in ("bg", "char", "npc", "img"):
        prefix = "img"
    if not data_url.startswith("data:image/"):
        raise HTTPException(status_code=400, detail="Geçersiz görsel formatı.")

    header, _, b64_part = data_url.partition(",")
    if not b64_part:
        raise HTTPException(status_code=400, detail="Görsel verisi boş.")

    ext = "png"
    if "image/jpeg" in header or "image/jpg" in header:
        ext = "jpg"
    elif "image/webp" in header:
        ext = "webp"
    elif "image/gif" in header:
        ext = "gif"

    raw_bytes = base64.b64decode(b64_part)
    uploads_dir = STATIC_DIR / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)
    fname = f"{prefix}_{int(time.time() * 1000)}.{ext}"
    (uploads_dir / fname).write_bytes(raw_bytes)
    return {"ok": True, "url": f"/static/uploads/{fname}"}


@app.post("/api/action")
async def api_post_action(payload: dict[str, Any]) -> dict[str, Any]:
    action = str(payload.get("action", "")).strip()
    params = payload.get("params") or payload.get("payload") or {}
    if not action:
        raise HTTPException(status_code=400, detail="'action' alanı zorunludur.")
    return await hub.handle_action(action, params)


@app.post("/api/obs/test")
async def api_obs_test(payload: dict[str, Any]) -> dict[str, Any]:
    cfg_obs = config_store.get().get("obs", {})
    host = str(payload.get("host", cfg_obs.get("host", "127.0.0.1")))
    port = int(payload.get("port", cfg_obs.get("port", 4455)))
    password = str(payload.get("password", cfg_obs.get("password", "")))
    result = await asyncio.to_thread(obs_service.test_connection, host, port, password)
    await hub.broadcast_state()
    return result


@app.get("/api/obs/inspect")
async def api_obs_inspect() -> dict[str, Any]:
    cfg_obs = config_store.get().get("obs", {})
    return await asyncio.to_thread(obs_service.inspect_resources, cfg_obs)


@app.post("/api/obs/auto-setup")
async def api_obs_auto_setup(payload: dict[str, Any] | None = None) -> dict[str, Any]:
    cfg = config_store.get()
    body = payload or {}
    host = str(body.get("host", cfg["obs"].get("host", "127.0.0.1")))
    port = int(body.get("port", cfg["obs"].get("port", 4455)))
    password = str(body.get("password", cfg["obs"].get("password", "")))

    # Girilen OBS bağlantı bilgilerini config.json'a da kaydet
    if (
        cfg["obs"].get("host") != host
        or cfg["obs"].get("port") != port
        or cfg["obs"].get("password") != password
    ):
        cfg["obs"]["host"] = host
        cfg["obs"]["port"] = port
        cfg["obs"]["password"] = password
        cfg = config_store.save(cfg)

    result = await asyncio.to_thread(obs_service.auto_setup_obs, cfg, host, port, password)
    if result.get("ok"):
        await asyncio.to_thread(obs_service.reset_connection, cfg["obs"])
    await hub.broadcast_state()
    return result


@app.get("/api/clips")
async def api_get_clips() -> dict[str, Any]:
    if not CLIPS_LOG_PATH.exists():
        return {"lines": []}
    lines = [
        ln
        for ln in CLIPS_LOG_PATH.read_text(encoding="utf-8").splitlines()
        if ln.strip()
    ]
    return {"lines": lines[-100:]}


@app.delete("/api/clips")
async def api_clear_clips() -> dict[str, Any]:
    if CLIPS_LOG_PATH.exists():
        CLIPS_LOG_PATH.write_text("", encoding="utf-8")
    return {"ok": True}


# ---------------------------------------------------------------------------
# WebSocket Endpoint (Real-Time Sync for /control, /settings, /overlay)
# ---------------------------------------------------------------------------
@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket) -> None:
    await hub.connect_ws(ws)
    try:
        while True:
            msg = await ws.receive_json()
            msg_type = msg.get("type")
            if msg_type == "action":
                try:
                    await hub.handle_action(
                        str(msg.get("action", "")),
                        msg.get("params") or msg.get("payload") or {},
                    )
                except HTTPException as exc:
                    await ws.send_json({"type": "error", "detail": exc.detail})
            elif msg_type == "save_buttons":
                buttons = msg.get("buttons")
                if isinstance(buttons, list):
                    cfg = config_store.get()
                    cfg["buttons"] = buttons
                    config_store.save(cfg)
                    await hub.broadcast_config()
            elif msg_type == "ping":
                await ws.send_json({"type": "pong"})
    except WebSocketDisconnect:
        hub.disconnect_ws(ws)
    except Exception as exc:
        logger.debug("WebSocket bağlantısı kapandı: %s", exc)
        hub.disconnect_ws(ws)


if __name__ == "__main__":
    uvicorn.run(
        app,
        host="0.0.0.0",
        port=8000,
        log_level="info",
    )
