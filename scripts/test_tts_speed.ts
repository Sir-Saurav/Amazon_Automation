import axios from 'axios';

async function testFullScriptTTS() {
  const longText = `The ASUS ROG Zephyrus G14 is an absolute powerhouse that completely redefines what a compact 14-inch gaming laptop can achieve. Built with a premium CNC aluminum chassis and sporting a sleek, minimalist aesthetic, this machine looks just as natural in a professional boardroom as it does on a competitive gaming desk. Under the hood, you get the cutting-edge AMD Ryzen 9 processor paired with NVIDIA GeForce RTX 4070 graphics, giving you jaw-dropping frame rates and desktop-class rendering capabilities in a device that weighs under 3.5 pounds. 

The highlight of the G14 experience is without question the gorgeous ROG Nebula OLED display. With its razor-sharp 2.8K resolution, 120Hz refresh rate, and 0.2ms response time, visuals are fluid, crisp, and bursting with vibrant color. Deep true blacks and 100 percent DCI-P3 coverage mean games look breathtaking and color-critical creative work is spot on. 

In terms of thermal performance, ASUS has integrated their advanced Intelligent Cooling system with liquid metal and dual Arc Flow fans. Even during extended marathon gaming sessions, surface temperatures remain comfortable and fan noise is remarkably well controlled compared to bulkier competitors. Battery endurance is another massive win, delivering up to 9 to 10 hours of real-world productivity on a single charge. 

While the memory is soldered on this generation and you only get one M.2 SSD slot, the overall balance of raw power, portability, display brilliance, and battery endurance makes the ASUS ROG Zephyrus G14 one of the undisputed best gaming laptops of the year.`;

  console.log(`Testing full script TTS: ${longText.length} characters with Andrew Multilingual...`);
  const t0 = Date.now();

  try {
    const res = await axios.post('http://127.0.0.1:4000/api/tts', {
      text: longText,
      voice: 'en-US-AndrewMultilingualNeural',
    }, {
      responseType: 'arraybuffer',
      timeout: 120_000,
    });

    const elapsed = ((Date.now() - t0) / 1000).toFixed(2);
    console.log(`✓ SUCCESS! Generated ${res.data.byteLength} bytes of MP3 audio in ${elapsed}s!`);
  } catch (err: any) {
    console.error('✗ TTS test failed:', err.response?.data ? Buffer.from(err.response.data).toString() : err.message);
  }
}

testFullScriptTTS();
