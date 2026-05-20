# Amazon Image Scraper & Video Generator

This project is a full-stack application built with React, Vite, and Express. It allows you to scrape Amazon product images and generate AI-powered review videos using Google Gemini.

## Prerequisites

To run this project locally on your device, you will need:
- [Node.js](https://nodejs.org/) (v18 or newer recommended)
- A [Google Gemini API Key](https://aistudio.google.com/app/apikey)
- A [ScrapingBee API Key](https://www.scrapingbee.com/) (for scraping Amazon product pages)

## Setup Instructions

1. **Download the Code**
   If you haven't already, download the code as a ZIP file (using the "Export to ZIP" option in the AI Studio settings menu) and extract it to a folder on your computer.

2. **Install Dependencies**
   Open your terminal, navigate to the extracted folder, and run:
   ```bash
   npm install
   ```

3. **Configure Environment Variables**
   Create a new file named `.env` in the root directory of the project (next to `package.json`).
   Copy the contents from `.env.example` into your new `.env` file and add your actual API keys:
   ```env
   GEMINI_API_KEY="your_gemini_api_key_here"
   SCRAPINGBEE_API_KEY="your_scrapingbee_api_key_here"
   ```

4. **Run the Development Server**
   Start the local development server by running:
   ```bash
   npm run dev
   ```

5. **Open the App**
   Once the server starts, open your browser and navigate to:
   [http://localhost:3000](http://localhost:3000)

## Features
- **Single Mode:** Scrape a single Amazon product URL, generate an AI review script, synthesize text-to-speech audio, and render a slideshow video.
- **Batch Mode:** Process multiple Amazon URLs sequentially and save the generated videos and metadata directly to a local folder on your device.
- **Settings:** Configure your ScrapingBee API key directly from the UI.

## Troubleshooting
- **Scraping Fails:** Ensure your ScrapingBee API key is correct and has sufficient credits. Amazon has strict anti-scraping measures, which is why ScrapingBee is required.
- **Video Rendering Issues:** The video rendering uses the browser's native `MediaRecorder` API. Ensure you are using a modern browser like Chrome or Edge.
