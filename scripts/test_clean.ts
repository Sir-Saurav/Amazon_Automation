import { cleanScript } from '../src/utils/aiUtils';

const mistralText = `***(0:00 - 0:15) HOOK – NO FLUFF, JUST IMPACT***

*"Okay, let’s cut through the noise—because if you’ve ever dragged a cheap Bluetooth speaker to the backyard, only to have it sound like a kazoo in a wind tunnel, you know the game-changer when you find one that actually works. The Bose SoundLink Flex (2nd Gen) has been blowing up reviews, but is it actually worth the price tag, or are you just paying for the logo? Let’s find out."*

---

*(0:15 - 0:45) WHO THIS IS FOR – THE REAL-WORLD SCENARIO*

*"If you’re someone who lives for weekend camping trips, pool days, or just wants a speaker that can survive a sudden downpour without dying, this is built for you. Picture this: you're grilling in the backyard, your phone’s halfway across the lawn, and your speaker gets knocked off the table into the grass—or worse, the pool. With the SoundLink Flex, you don’t even flinch. It floats. It’s IP67 rated. And the sound? It fills the whole patio without distorting, even when you crank it."*`;

console.log('Original length:', mistralText.length);
const cleaned = cleanScript(mistralText);
console.log('Cleaned length:', cleaned.length);
console.log('Cleaned text:\n', cleaned);
