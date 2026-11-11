import sys
import os
import re
import asyncio
import time
import edge_tts

def sanitize_text_for_tts(text: str) -> str:
    """
    Sanitizes raw script text to eliminate symbols, strange unicode characters,
    em-dashes, or control characters that can cause Edge-TTS WebSockets to stall or drop audio.
    """
    if not text:
        return ""
    
    # Replace smart quotes, apostrophes, dashes, ellipses, non-breaking spaces
    t = text
    t = t.replace('\u2018', "'").replace('\u2019', "'").replace('`', "'")
    t = t.replace('\u201c', '"').replace('\u201d', '"')
    t = t.replace('\u2013', '-').replace('\u2014', ' - ').replace('—', ' - ').replace('–', ' - ')
    t = t.replace('\u2026', '...').replace('…', '...')
    t = t.replace('\u00a0', ' ').replace('\u200b', '').replace('\ufeff', '')
    
    # Remove bracketed/parenthetical stage cues ONLY (e.g. [pause], (music), [applause])
    stage_cue_pattern = r'\[\s*(?:pause|music|applause|laughter|intro|outro|sfx|sound\s+effects?|b-roll|cut\s+to[^\s\]]*)\s*\]'
    t = re.sub(stage_cue_pattern, ' ', t, flags=re.IGNORECASE)
    stage_cue_pattern_paren = r'\(\s*(?:pause|music|applause|laughter|intro|outro|sfx|sound\s+effects?|b-roll|cut\s+to[^\s\)]*)\s*\)'
    t = re.sub(stage_cue_pattern_paren, ' ', t, flags=re.IGNORECASE)
    
    # Convert remaining brackets and parentheses into spaces so all spoken text/specs inside are preserved
    t = t.replace('(', ' ').replace(')', ' ').replace('[', ' ').replace(']', ' ')
    
    # Normalize ampersands and spoken symbols
    t = re.sub(r'\s*&\s*', ' and ', t)
    t = re.sub(r'[*#_`~>]', ' ', t)
    
    # Normalize multiple whitespace, newlines to single line
    t = re.sub(r'\s+', ' ', t).strip()
    return t

async def synthesize(text_file: str, voice: str, out_file: str, rate: str = None, pitch: str = None):
    with open(text_file, 'r', encoding='utf-8', errors='replace') as f:
        raw_text = f.read()
    
    text = sanitize_text_for_tts(raw_text)
    if not text:
        sys.stderr.write("Error: Text is empty after sanitization\n")
        sys.exit(1)
    
    comm_kwargs = {
        "text": text,
        "voice": voice,
    }
    # Rate and pitch only — never inject SSML. edge-tts wraps text in its own SSML
    # and escapes tags, so <break>/<emphasis>/<say-as> would be spoken or ignored.
    if rate and typeof_rate_valid(rate):
        comm_kwargs["rate"] = rate.strip()
    if pitch and typeof_pitch_valid(pitch):
        comm_kwargs["pitch"] = pitch.strip()

    max_retries = 4
    last_err = None

    for attempt in range(1, max_retries + 1):
        try:
            if os.path.exists(out_file):
                try:
                    os.unlink(out_file)
                except Exception:
                    pass

            communicate = edge_tts.Communicate(**comm_kwargs)
            await communicate.save(out_file)
            
            # Edge-TTS yields ~300-600 bytes of MP3 per char at 48kbps.
            # 25 bytes/char provides a solid floor that catches premature connection drops
            # without false-positive failures on concise sentences.
            min_expected_bytes = 180 if len(text) < 48 else max(400, int(len(text) * 18))
            current_size = os.path.getsize(out_file) if os.path.exists(out_file) else 0

            if os.path.exists(out_file) and current_size >= min_expected_bytes:
                print(f"SUCCESS: Generated {current_size} bytes for voice {voice} on attempt {attempt}")
                return
            else:
                raise RuntimeError(f"Output audio truncated or too small ({current_size} bytes, expected >= {min_expected_bytes} bytes for {len(text)} chars)")
        except Exception as e:
            last_err = e
            err_str = str(e)
            if "403" in err_str or "Invalid response status" in err_str:
                sys.stderr.write(f"Edge TTS 403 Forbidden: Microsoft WebSocket rejected connection ({err_str}). Please upgrade edge-tts: python -m pip install --upgrade edge-tts\n")
                sys.exit(1)
            if attempt < max_retries:
                backoff = 1.0 * attempt + (0.3 * attempt)
                sys.stderr.write(f"Warning: Edge TTS attempt {attempt} error ({err_str}), retrying in {backoff:.1f}s...\n")
                await asyncio.sleep(backoff)
            if os.path.exists(out_file):
                try:
                    os.unlink(out_file)
                except Exception:
                    pass

    sys.stderr.write(f"Synthesis error after {max_retries} attempts for voice {voice}: {str(last_err)}\n")
    sys.exit(1)

def typeof_rate_valid(rate: str) -> bool:
    if not rate:
        return False
    r = rate.strip()
    return (r.startswith(('+', '-')) and r.endswith('%') and len(r) >= 3)

def typeof_pitch_valid(pitch: str) -> bool:
    if not pitch:
        return False
    r = pitch.strip()
    return (r.startswith(('+', '-')) and r.endswith('Hz') and len(r) >= 4)

def main():
    if len(sys.argv) < 4:
        sys.stderr.write("Usage: python tts_generator.py <input_text_file> <voice> <output_mp3_file> [rate] [pitch]\n")
        sys.exit(1)
        
    text_file = sys.argv[1]
    voice = sys.argv[2]
    out_file = sys.argv[3]
    rate = sys.argv[4] if len(sys.argv) > 4 else None
    pitch = sys.argv[5] if len(sys.argv) > 5 else None
    
    try:
        asyncio.run(synthesize(text_file, voice, out_file, rate, pitch))
    except Exception as e:
        sys.stderr.write(f"Fatal error: {str(e)}\n")
        sys.exit(1)

if __name__ == "__main__":
    main()
