import axios from 'axios';
import { cleanScript } from '../src/utils/aiUtils';

async function testPipeline() {
  console.log('Testing System Pipeline...');

  // 1. Test YouTube Channels Endpoint
  try {
    const chRes = await axios.get('http://127.0.0.1:4000/api/youtube/channels');
    console.log('✓ YouTube Channels API responded:', chRes.data.channels.length, 'channels configured.');
    chRes.data.channels.forEach((c: any) => {
      console.log(`  - ${c.name} (${c.channelId}): ${c.uploadsToday}/${c.dailyLimit} uploads today [Connected: ${c.isConnected}]`);
    });
  } catch (err: any) {
    console.error('✗ YouTube Channels API failed:', err.message);
  }

  // 2. Test AI Text Generation with Mistral
  try {
    console.log('\nTesting AI Script Generation with Mistral (mistral-small-latest)...');
    const aiRes = await axios.post('http://127.0.0.1:4000/api/generate-text', {
      provider: 'mistral',
      prompt: 'Write a high-converting, 30-word spoken tech review script for "ASUS ROG Zephyrus G14". Dave2D style, no headers, no filler.'
    }, { timeout: 35000 });

    console.log('✓ AI Generation succeeded via provider:', aiRes.data.provider, '| Model:', aiRes.data.model);
    console.log('Raw output preview:', aiRes.data.text.substring(0, 150) + '...');
    
    const cleaned = cleanScript(aiRes.data.text);
    console.log('Cleaned script preview:', cleaned.substring(0, 150) + '...');
  } catch (err: any) {
    console.error('✗ AI Script Generation failed:', err.response?.data || err.message);
  }

  // 3. Test TTS Audio Generation
  try {
    console.log('\nTesting Edge TTS synthesis with Andrew Multilingual (#1)...');
    const ttsRes = await axios.post('http://127.0.0.1:4000/api/tts', {
      text: "The ASUS ROG Zephyrus G14 packs incredible performance into a compact, ultra-portable chassis without breaking a sweat.",
      voice: "en-US-AndrewMultilingualNeural"
    }, { responseType: 'arraybuffer', timeout: 35000 });

    console.log('✓ Edge TTS Audio generated successfully:', ttsRes.data.byteLength, 'bytes of MP3 audio.');
  } catch (err: any) {
    console.error('✗ Edge TTS failed:', err.response?.data || err.message);
  }
}

testPipeline();
