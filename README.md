<div align="center">

# ❖ ScryCast

**Lightweight IRL Tabletop RPG (D&D) Spotlight, Live Frame Studio & OBS Overlay System**

[![License: MIT](https://img.shields.io/badge/License-MIT-C8A96A.svg)](LICENSE)
[![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-3776AB.svg)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-WebSocket-009688.svg)](https://fastapi.tiangolo.com/)
[![OBS WebSocket v5](https://img.shields.io/badge/OBS%20WebSocket-v5-302E31.svg)](https://obsproject.com/)

[English](#english) • [Türkçe](#türkçe)

</div>

---

## English

**ScryCast** is a lightweight, self-hosted production suite built for **in-person (IRL) D&D / TTRPG livestreams and recordings**. Designed around a minimalist dark-obsidian and aged-gold fantasy aesthetic, it uses OBS Studio strictly as a rendering engine while giving the DM or producer a fast, touch-friendly web control panel accessible from any phone, tablet, or secondary monitor on the local network.

### ✨ Key Features

- **3-Column Touch Control Panel (`/control`)**
  - **Views (Cameras):** 1-tap switching between Player, Table Wide, Battlemap, and DM/NPC scenes with automatic OBS & overlay frame synchronization.
  - **Party & Live HP Management:** Instant damage/heal (`-5`, `-1`, `+1`, `+5`, custom, Temp HP), **selective AoE targeting** (Full Damage, Half Damage for saves, Bulk Heal, and Long Rest), condition toggles, and Death Saves.
  - **d20 + Affinity Dice Roller:** 1–20 quick numpad with bonus/penalty (`+4`, `-2`) stepper and optional 1-tap instant roll.
  - **NPC Library & Instant NPC:** Searchable NPC roster with DM-only notes, NPC HP tracking, auto-switching to a dedicated `DM / NPC` view, and a 1-line impromptu NPC/location input.
  - **Clip Marker & Live SFX Controls:** Manual clip timestamping (`clips_log.txt`) and live Mute/Volume control for overlay sound effects.
- **Visual 16:9 Frame Studio (`/frames`)**
  - WYSIWYG drag-and-resize editor with keyboard shortcuts (`Ctrl+C/V/D`, `Del`, `Ctrl+Z/Y`, Arrow keys, `Ctrl+S`).
  - **7 Dynamic Widgets:** Camera Cutout, Portrait (`Rect` / `Gothic Arch` / `Circle`), Ornate Animated HP Bar (**Horizontal** or **Vertical**, with delayed damage trail, floating `-X/+X` numbers, and split 3/3 Gold & Crimson Death Saves at `0 HP`), Player Tag (Portrait + RP Name + Class/Level + Player Name), **Player Banner** (Full Character Sheet with AC, Passive Perception, Initiative, `STR/DEX/CON/INT/WIS/CHA` + 5e modifiers, and Conditions), Unlabeled d20 Dice Sigil, and Decorative Panels.
  - **8 Color-Reactive Spellcraft Backdrops** + custom background image upload.
- **OBS Overlay (`/overlay`)**
  - Transparent `1920x1080` Browser Source driven in real time via WebSocket.
  - **2-Stage d20 + Affinity Animation:** Spins the unlabeled d20 sigil → locks the natural roll → glides and merges `+X/-X` into the final total. `NAT 20` and `NAT 1` effects (and automatic clip logging) always trigger on the **natural** roll; mid-range glows scale with the **total**.
  - **Built-in Web Audio SFX Engine:** Synthesized, zero-dependency fantasy sound effects (dice rattle, affinity merge, `NAT 20` chime, `NAT 1` thud, damage/heal/Temp HP, NPC enter).
- **Streamlined Settings (`/settings`) & Single-File Hot-Reload**
  - Live OBS WebSocket scene discovery and **1-Click OBS Auto-Setup** (creates missing scenes and places `DnD Overlay` on the top layer).
  - Local portrait uploads (`static/uploads/`) with zero external storage dependencies.
  - All configuration lives in a single `config.json` with hot-reload.

### 🚀 Quick Start (Windows)

#### Option 1: One-Click Launcher
1. Install [Python 3.10+](https://www.python.org/downloads/) (check **"Add Python to PATH"** during setup).
2. Clone or download this repository.
3. Double-click **`start.bat`** — it automatically creates `.venv`, installs dependencies, and launches ScryCast on `http://0.0.0.0:8000`.

#### Option 2: Manual Setup
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python main.py
```

Open in your browser:
- **Control Panel:** `http://127.0.0.1:8000/control`
- **Frame Studio:** `http://127.0.0.1:8000/frames`
- **Settings:** `http://127.0.0.1:8000/settings`
- **OBS Browser Source:** `http://127.0.0.1:8000/overlay` (`1920x1080`)

### 🎬 OBS Studio Setup
1. In OBS Studio, go to **Tools → WebSocket Server Settings**, enable the WebSocket server (default port `4455`), and note your password (if any).
2. Open `http://127.0.0.1:8000/settings`, enter your OBS Host/Port/Password, and click **Test Connection**.
3. Configure your **Views** (assign each View to an OBS Scene and Frame Template), then click **Auto-Setup OBS Scenes & Overlay** to automatically add `DnD Overlay` (`1920x1080`) to the top layer of your scenes.
4. *(Optional)* To hear overlay SFX in your headphones as well as on stream, set `DnD Overlay` audio monitoring to **Monitor and Output** in the OBS Audio Mixer.

### 📱 Phone / Tablet Access (Windows Firewall)
To open `/control` from a tablet or phone on the same Wi-Fi network, allow TCP port `8000` in Windows Defender Firewall (run PowerShell as Administrator):
```powershell
New-NetFirewallRule -DisplayName "ScryCast Port 8000" -Direction Inbound -Protocol TCP -LocalPort 8000 -Action Allow
```
Then open the LAN URL shown in `/settings` (e.g. `http://192.168.1.42:8000/control`).

---

## Türkçe

**ScryCast**, **masa başı (IRL) D&D / TTRPG canlı yayınları ve kayıtları** için geliştirilmiş hafif, yerel ağdan yönetilebilen bir yayın kontrol paneli, görsel çerçeve stüdyosu ve OBS overlay uygulamasıdır. OBS Studio'yu yalnızca bir görüntü motoru olarak kullanır; tüm sahne, çerçeve, can barı, zar ve NPC yönetimini telefon, tablet veya ikinci ekrandan tek dokunuşla yapmanı sağlar.

### ✨ Öne Çıkan Özellikler

- **3 Sütunlu Dokunmatik Kontrol Paneli (`/control`)**
  - **Görünümler (Kameralar):** Oyuncu, Genel Masa, Harita ve NPC/DM görünümleri arasında tek dokunuşla OBS sahnesi + çerçeve geçişi.
  - **Parti & Canlı HP Yönetimi:** Hızlı hasar/iyileştirme (`-5`, `-1`, `+1`, `+5`, özel miktar, Temp HP), **seçmeli AoE atak sistemi** (Tam Hasar, kurtarma zarını geçenler için Yarı Hasar `½`, Toplu İyileşme ve `Long Rest`), durum etiketleri ve Ölüm Kurtarma.
  - **d20 + Affinity Zar Paneli:** 1–20 hızlı zar tuş takımı, `+ / -` Affinity bonusu ve opsiyonel `1-Tık At` modu.
  - **NPC Kütüphanesi & Anlık NPC:** Aranabilir NPC listesi, yalnızca DM'in gördüğü notlar, NPC HP takibi, tanımlıysa `NPC / DM` görünümüne otomatik geçiş ve doğaçlama anlık NPC/mekan girişi.
  - **Klip İşaretleyici & Canlı SFX Kontrolü:** `clips_log.txt` zaman damgası kaydı ve overlay ses efektleri için anlık Sessiz/Ses Seviyesi kontrolü.
- **16:9 Görsel Çerçeve Stüdyosu (`/frames`)**
  - Sürükle-bırak ve boyutlandırma destekli görsel editör (`Ctrl+C/V/D`, `Del`, `Ctrl+Z/Y`, yön tuşları, `Ctrl+S`).
  - **7 Dinamik Bileşen:** Kamera Penceresi, Portre (`Dikdörtgen` / `Kemerli` / `Yuvarlak`), Animasyonlu Can Barı (**Yatay** veya **Dikey**, gecikmeli hasar izi, uçan `-X/+X` sayıları ve `0 HP`'de üst yarı sarı 3/3 — alt yarı kırmızı 3/3 bölünmüş Ölüm Kurtarma barı), Oyuncu Etiketi (Portre + RP İsmi + Sınıf/Seviye + Gerçek İsim), **Oyuncu Bayrağı** (AC, Pasif Algı, İnisiyatif, `STR/DEX/CON/INT/WIS/CHA` + otomatik 5e bonusları ve Durumlar), Yazısız d20 Zar Mührü ve Dekoratif Paneller.
  - **8 Renge Duyarlı Büyüsel SVG Arka Plan** + özel arka plan görseli yükleme.
- **OBS Overlay (`/overlay`)**
  - WebSocket üzerinden anlık güncellenen şeffaf `1920x1080` Browser Source katmanı.
  - **2 Aşamalı d20 + Affinity Animasyonu:** Yazısız d20 mührü döner → doğal zar kilitlenir → `+X/-X` bonusu merkeze kayıp birleşerek toplam sonuca güncellenir. `NAT 20` ve `NAT 1` efektleri (ve otomatik klip logu) her zaman **doğal zar** üzerinden tetiklenir.
  - **Dahili Web Audio SFX Motoru:** Harici ses dosyası gerektirmeyen fantastik ses efektleri (zar yuvarlanma, Affinity birleşme, `NAT 20`, `NAT 1`, hasar, iyileşme, Temp HP, NPC girişi).
- **Sade Ayarlar Paneli (`/settings`) & Tek Dosyada Hot-Reload**
  - OBS'ten sahneleri otomatik çekme ve **Tek Tık OBS Otomatik Kurulum**.
  - Yerel portre yükleme (`static/uploads/`).
  - Tüm veriler yeniden başlatma gerektirmeden tek bir `config.json` dosyasında tutulur.

### 🚀 Hızlı Kurulum (Windows)

#### Yöntem 1: Tek Tık Başlatıcı
1. [Python 3.10+](https://www.python.org/downloads/) kurun (kurulumda **"Add Python to PATH"** kutucuğunu işaretleyin).
2. Projeyi indirin veya klonlayın.
3. **`start.bat`** dosyasına çift tıklayın — `.venv` ortamını kurar, paketleri yükler ve sunucuyu `http://0.0.0.0:8000` adresinde başlatır.

#### Yöntem 2: Manuel Kurulum
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python main.py
```

Tarayıcı adresleri:
- **Kontrol Paneli:** `http://127.0.0.1:8000/control`
- **Çerçeve Stüdyosu:** `http://127.0.0.1:8000/frames`
- **Ayarlar:** `http://127.0.0.1:8000/settings`
- **OBS Browser Source:** `http://127.0.0.1:8000/overlay` (`1920x1080`)

### 🎬 OBS Studio Kurulumu
1. OBS Studio'da **Tools → WebSocket Server Settings** yolundan WebSocket sunucusunu açın (varsayılan port: `4455`).
2. `http://127.0.0.1:8000/settings` sayfasından OBS bilgilerinizi girip **Bağlantıyı Test Et** butonuna basın.
3. **Görünümler** listesinden OBS sahnelerinizi ve çerçeve şablonlarınızı seçip **⚡ OBS Sahnelerini ve Overlay'i Otomatik Kur** butonuna tıklayın.
4. *(Opsiyonel)* Ses efektlerini yayının yanı sıra kendi kulaklığınızdan da duymak için OBS Audio Mixer'da `DnD Overlay` sesini **Monitor and Output** yapabilirsiniz.

### 📱 Telefon / Tabletten Bağlanma (Windows Güvenlik Duvarı)
Aynı Wi-Fi ağındaki telefon/tabletten erişmek için PowerShell'i **Yönetici olarak** açıp 8000 portuna izin verin:
```powershell
New-NetFirewallRule -DisplayName "ScryCast Port 8000" -Direction Inbound -Protocol TCP -LocalPort 8000 -Action Allow
```
Ardından `/settings` sayfasında gösterilen yerel ağ adresini (örn. `http://192.168.1.42:8000/control`) telefon/tablette açın.

---

## 📄 License / Lisans

Released under the [MIT License](LICENSE) — free to use, modify, and share.  
Created by **McKuru**.
