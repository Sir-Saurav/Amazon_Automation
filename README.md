# Amazon Video Creator — Laptop Hardware Edition

An autonomous AI pipeline that scrapes Amazon product pages, crafts high-converting review scripts with timestamps and YouTube SEO metadata, synthesizes natural neural speech with Microsoft Edge TTS, and renders 1080p / 60 FPS MP4 videos directly using **GPU WebCodecs NVENC Hardware Acceleration**.

---

## 💻 Hardware Capabilities & Performance Profile
- **Target Specs:** Ryzen 7 + 16GB RAM + 6GB RTX 3050 GPU (or similar)
- **Hardware Acceleration:** WebCodecs (`prefer-hardware`) via Direct3D/NVENC for rapid rendering
- **Batch Concurrency:** Default 2 workers (safe memory profile for 16 GB RAM)
- **Voice Engine:** Edge TTS Neural Speech (Ryan, Liam, Andrew, Steffan, Ava, Emma)
- **AI Models:** Auto-failover: Groq Llama 3.3 70B → Gemini 2.0 Flash → Local Ollama / Cloudflare

---

## 🚀 Quick Start (Windows Laptop)

### Method 1: One-Click Launch (Recommended)
Double click `run.bat` in this folder. It will:
1. Check Node.js and Python
2. Auto-install missing Python/pip dependencies (`edge-tts`)
3. Launch the server with 8GB dedicated heap on `http://localhost:4000`
4. Automatically open the web browser

### Method 2: Manual Terminal Run
1. Install Node dependencies:
   ```bash
   npm install
   ```
2. Install Python Edge TTS:
   ```bash
   python -m pip install -r requirements.txt
   ```
3. Launch development server:
   ```bash
   npm run dev
   ```
4. Open [http://localhost:4000](http://localhost:4000)

---

## ⚙️ Configuration (`.env`)

Create or update `.env` in the root folder:

```env
# AI Providers (at least one recommended)
GROQ_API_KEY=your_groq_api_key_here
GEMINI_API_KEY=your_gemini_api_key_here

# Local AI / Ollama (Optional - 100% Free & Offline on GPU)
# Run `ollama run llama3.2` locally, then select 'ollama' in app settings
LOCAL_AI_URL=http://127.0.0.1:11434/v1/chat/completions
LOCAL_AI_MODEL=llama3.2

# Optional Paid Scrapers (Direct Amazon fetch is built-in as free fallback)
SCRAPINGBEE_API_KEY=
PEXELS_API_KEY=

# Server Port
PORT=4000
```

---

## 🌟 Key Features
- **Single Mode:** Scrape any Amazon URL, generate AI script, preview neural voiceover, and export high-bitrate 1080p MP4.
- **Batch Automation Mode:** Queue multiple products with parallel rendering (concurrency = 2) and auto-save directly to local disk folders.
- **Live System Diagnostics Header:** Real-time visibility into GPU acceleration, Python TTS engine, and active AI models.
- **Dynamic Overlays:** Glowing neon progress bar, Ken Burns pan-zoom, conversion badges, and QR scan-to-buy links.
- **Complete SEO Export:** Auto-generated YouTube title, description, timestamps/chapters, tags, and hashtag blocks.
