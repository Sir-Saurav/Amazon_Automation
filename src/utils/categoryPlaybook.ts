/**
 * Category playbook (2026-12-11).
 *
 * One source of truth for "what is this product and what do its buyers care about", so the script
 * writer sells a keyboard like a keyboard (typing feel, connection, battery, layout) and never
 * borrows laptop talk (RAM, processor). The product type comes from the same classifier the
 * channel filters use (`classifyProduct`, head noun of the title), not from loose keyword matches:
 * "Laptop Keyboard, Wireless..." is a keyboard, "Charger for Laptop" is a charger.
 */

import { classifyProduct } from './productFilter';

export interface CategoryPlay {
  /** Plain noun the narrator uses ("keyboard", "power bank"). */
  noun: string;
  /** What buyers of this type judge first, most important first. The writer orders features by this. */
  buyerCares: string[];
  /** Real-life moments that make features land for this type. */
  moments: string[];
  /** A sample hook line in the right spirit (structure only; the writer must use this product's own facts). */
  hookExample: string;
}

const PLAYS: Record<string, CategoryPlay> = {
  laptop: {
    noun: 'laptop',
    buyerCares: ['everyday speed with many apps and tabs open (processor, RAM)', 'battery life away from a plug', 'screen size, sharpness and brightness', 'weight and build for carrying', 'storage space', 'keyboard, touchpad and webcam for calls', 'ports for chargers, drives and monitors', 'school, work, creative and coding use'],
    moments: ['a full day of classes without hunting for an outlet', 'a video call that does not freeze', 'thirty browser tabs during exam week', 'editing family photos on the couch', 'a long flight'],
    hookExample: 'Most laptops at this price slow down the moment you open a few tabs; here is what this one does differently.',
  },
  chromebook: {
    noun: 'Chromebook',
    buyerCares: ['fast start-up and simple, safe software', 'battery life for a school day', 'screen and keyboard comfort', 'durability for kids and students', 'Google apps, Classroom and Android apps', 'weight', 'ports'],
    moments: ['homework in Google Docs', 'a Zoom class from the kitchen table', 'a kid carrying it in a school bag'],
    hookExample: 'If your homework already lives in Google Docs, you may not need a pricey laptop at all.',
  },
  desktop: {
    noun: 'computer',
    buyerCares: ['speed for everyday work, school, creative apps or games (processor, RAM, graphics)', 'storage and upgrade room', 'ports and how many screens it can drive', 'size on the desk and noise', 'Wi-Fi and Bluetooth', 'what comes in the box'],
    moments: ['a home office that boots up in seconds', 'a family computer for homework and streaming', 'a dorm desk with no room to spare'],
    hookExample: 'This little box runs a full desk setup and takes up less space than a hardcover book.',
  },
  monitor: {
    noun: 'monitor',
    buyerCares: ['size and sharpness (resolution)', 'smoothness for games and scrolling (refresh rate, response time)', 'colour and brightness', 'eye comfort (flicker free, low blue light)', 'connections (HDMI, DisplayPort, USB-C)', 'stand adjustments and wall mounting', 'speakers or extras'],
    moments: ['two documents side by side', 'a fast shooter where every frame counts', 'a laptop plugged in with one cable', 'late-night work without tired eyes'],
    hookExample: 'Working off a small laptop screen all day is a pain your neck notices first.',
  },
  portable_monitor: {
    noun: 'portable monitor',
    buyerCares: ['size and weight in a bag', 'one-cable USB-C connection', 'sharpness and brightness', 'stand or case design', 'works with laptops, phones and consoles'],
    moments: ['a second screen in a hotel room', 'a Switch on a long trip', 'a coffee-shop office'],
    hookExample: 'A second screen that fits in your laptop sleeve changes how much you get done on the road.',
  },
  tv: {
    noun: 'TV',
    buyerCares: ['picture quality (4K, HDR, brightness, contrast)', 'motion for sports and games (refresh rate, game mode)', 'smart platform and apps', 'sound', 'voice control and casting', 'HDMI ports for consoles', 'size for the room'],
    moments: ['a big game with friends', 'movie night with the lights off', 'a console plugged in for the weekend'],
    hookExample: 'Movie night looks very different when the TV can actually show what is in the dark scenes.',
  },
  projector: {
    noun: 'projector',
    buyerCares: ['brightness and picture size', 'resolution and sharpness', 'setup (keystone, focus, throw distance)', 'built-in apps and streaming', 'sound and connections', 'portability and fan noise'],
    moments: ['a backyard movie on a white sheet', 'a kids sleepover', 'a dorm wall turned into a cinema'],
    hookExample: 'A wall-sized picture for less than the price of a decent TV sounds too good, so let us check it.',
  },
  soundbar: {
    noun: 'soundbar',
    buyerCares: ['clear dialogue', 'bass and fullness (subwoofer)', 'surround or Dolby formats', 'easy TV connection (HDMI ARC, optical)', 'Bluetooth music', 'size under the TV'],
    moments: ['no more turning on subtitles to hear mumbled lines', 'an action movie that rumbles', 'music while cooking'],
    hookExample: 'If you keep turning on subtitles just to understand what actors say, your TV speakers are the problem.',
  },
  speaker: {
    noun: 'speaker',
    buyerCares: ['sound quality and loudness', 'bass', 'battery life', 'waterproof and rugged build', 'connection (Bluetooth range, pairing two speakers)', 'size and carrying', 'app or EQ controls if listed'],
    moments: ['a pool party', 'a camping trip', 'music in the shower', 'a desk upgrade from tinny laptop sound'],
    hookExample: 'Most small speakers sound fine until you turn them up; this is where this one is different.',
  },
  amplifier: {
    noun: 'amplifier',
    buyerCares: ['power and how many speakers it drives', 'sound clarity and low noise', 'inputs (Bluetooth, optical, RCA, USB, phono)', 'tone controls', 'size and heat', 'what it works with'],
    moments: ['old bookshelf speakers brought back to life', 'a turntable setup', 'a desk audio system'],
    hookExample: 'Those old speakers in your closet might only be missing one small box.',
  },
  streaming: {
    noun: 'streaming device',
    buyerCares: ['picture formats (4K, HDR, Dolby Vision)', 'speed of menus and apps', 'remote and voice control', 'app selection', 'Wi-Fi strength', 'setup'],
    moments: ['an old TV turned smart', 'a hotel TV on a trip', 'finding a show by voice'],
    hookExample: 'Your TV is not too old; its software probably is.',
  },
  smart_display: { noun: 'smart display', buyerCares: ['screen and sound', 'voice assistant', 'video calls and camera privacy', 'smart home control', 'photo frame features'], moments: ['a recipe on the counter', 'a video call with grandparents', 'turning off lights from bed'], hookExample: 'The kitchen is where a screen you can talk to earns its keep.' },
  security: {
    noun: 'camera',
    buyerCares: ['video clarity day and night', 'motion alerts and detection', 'two-way talk', 'storage (local or cloud) and fees if listed', 'power (battery, solar, wired)', 'weather resistance', 'app and setup'],
    moments: ['a package left at the door', 'checking on a pet from work', 'a noise in the driveway at night'],
    hookExample: 'Knowing who is at your door before you open it is worth more than most gadgets you own.',
  },
  smart_home: { noun: 'device', buyerCares: ['what it automates', 'app and voice control (Alexa, Google, Matter) if listed', 'setup ease', 'schedules and scenes', 'energy or safety features', 'reliability of connection'], moments: ['lights on before you get home', 'a coffee maker started from bed', 'checking if you left something on'], hookExample: 'The smallest smart home upgrades are often the ones you use every single day.' },
  networking: { noun: 'router', buyerCares: ['speed and Wi-Fi standard', 'coverage and dead zones', 'number of devices', 'ports', 'setup and app', 'parental controls and security'], moments: ['a video call in the back bedroom', 'gaming without lag spikes', 'a house full of phones and TVs'], hookExample: 'If one room in your house always buffers, the router is usually the reason.' },
  earbuds: {
    noun: 'earbuds',
    buyerCares: ['sound and bass', 'noise cancelling and transparency', 'battery life with the case', 'fit and comfort', 'sweat and water resistance', 'call quality (mics)', 'controls, app and connection'],
    moments: ['a loud train commute', 'a sweaty gym session', 'a long-haul flight', 'a call from a busy street'],
    hookExample: 'Earbuds that fall out on your third rep are not a bargain, at any price.',
  },
  headphones: {
    noun: 'headphones',
    buyerCares: ['sound quality', 'noise cancelling', 'comfort for long sessions', 'battery life', 'microphone for calls or gaming', 'connection (Bluetooth, wired, multipoint)', 'folding and carrying'],
    moments: ['an eight-hour workday', 'a plane engine drowned out', 'a late-night gaming session'],
    hookExample: 'Noise cancelling is the feature you only appreciate the first time a plane engine disappears.',
  },
  wearable: { noun: 'watch', buyerCares: ['health tracking (heart rate, sleep, SpO2)', 'workout modes and GPS', 'battery life', 'screen and comfort', 'notifications and calls', 'water resistance', 'phone compatibility'], moments: ['a morning run without the phone', 'a sleep report after a rough night', 'a message glanced at during a meeting'], hookExample: 'A watch that lasts a week between charges changes whether you actually wear it.' },
  tablet: { noun: 'tablet', buyerCares: ['screen size and quality', 'speed for apps and games', 'battery life', 'storage', 'stylus or keyboard support if listed', 'kids features if listed', 'speakers and cameras'], moments: ['a movie on a long drive', 'notes in a lecture', 'a kid watching cartoons in the back seat'], hookExample: 'A big screen for the couch does not need a laptop price.' },
  phone: { noun: 'phone', buyerCares: ['camera', 'battery life and charging', 'screen', 'speed', 'storage', 'durability and water resistance', 'software updates if listed'], moments: ['a concert video at night', 'a full day of maps and messages', 'a photo of a kid who will not sit still'], hookExample: 'A phone camera matters most at the moments you cannot redo.' },
  power: {
    noun: 'charger',
    buyerCares: ['capacity or output (mAh, watts)', 'how fast it charges what you own', 'how many devices at once (ports)', 'size and weight', 'compatibility (phones, laptops, tools, battery systems) as listed', 'safety protections if listed', 'what comes in the box'],
    moments: ['a dying phone right before a flight', 'a camping weekend', 'one outlet in a hotel room', 'tool batteries ready before the job starts'],
    hookExample: 'Running out of charge always happens at the worst possible moment, so let us fix that.',
  },
  webcam: { noun: 'webcam', buyerCares: ['video sharpness and frame rate', 'low-light and auto light correction', 'autofocus and framing', 'microphone', 'privacy cover', 'easy plug-and-play setup'], moments: ['a job interview over Zoom', 'a stream with a dim room', 'a daily standup'], hookExample: 'Your laptop camera is the reason you look tired on every call.' },
  microphone: { noun: 'microphone', buyerCares: ['voice clarity and background noise', 'pickup pattern', 'connection (USB, XLR, wireless) and range', 'monitoring and controls', 'mounting and accessories', 'battery for wireless mics'], moments: ['a podcast in a small room', 'a TikTok filmed outside', 'a gaming stream'], hookExample: 'Viewers forgive bad video long before they forgive bad audio.' },
  camera: { noun: 'camera', buyerCares: ['photo and video quality', 'stabilization', 'low light', 'battery', 'durability or waterproofing', 'ease of use and app', 'mounts and accessories'], moments: ['a bike ride filmed hands free', 'a snorkeling trip', 'a road trip record'], hookExample: 'The best camera is the one you actually bring, so size matters as much as specs.' },
  drone: { noun: 'drone', buyerCares: ['camera quality', 'flight time', 'stability and wind', 'range and control', 'safety features and ease for beginners', 'weight and rules'], moments: ['a beach sunset from above', 'a hiking trip', 'a first flight in the park'], hookExample: 'Seeing your own neighbourhood from the sky never gets old.' },
  gimbal: { noun: 'gear', buyerCares: ['stability or light output', 'battery', 'phone or camera compatibility', 'setup and portability', 'controls and app'], moments: ['a walking vlog', 'a ring-lit video call', 'a product shoot at home'], hookExample: 'Shaky footage is the fastest way to lose a viewer.' },
  stream_gear: { noun: 'gear', buyerCares: ['quality (video or audio)', 'connections', 'latency', 'software and controls', 'compatibility'], moments: ['a first stream', 'a podcast recording', 'console gameplay captured'], hookExample: 'Getting your setup to look and sound professional is mostly about one or two pieces.' },
  storage: { noun: 'drive', buyerCares: ['capacity', 'read and write speed', 'durability and drop resistance', 'compatibility (PC, Mac, phone, camera, console)', 'size', 'security or encryption if listed'], moments: ['a phone full of photos', 'a camera that needs fast cards', 'a backup before a laptop dies'], hookExample: 'Running out of space always happens in the middle of something important.' },
  printer: { noun: 'printer', buyerCares: ['print quality', 'speed', 'ink or toner cost and yield if listed', 'scanning and copying', 'wireless and phone printing', 'size and paper handling'], moments: ['homework due first thing in the morning', 'a shipping label', 'scanning a signed form'], hookExample: 'A printer you only need twice a month should not cost you a fortune in ink.' },
  office_gear: {
    noun: 'desk gear',
    buyerCares: ['comfort over long hours (typing or grip feel, ergonomics)', 'connection (wired, 2.4G receiver, Bluetooth, multi-device switching)', 'battery life or recharging', 'layout, keys and buttons', 'quiet or tactile feel', 'compatibility (Windows, Mac, iPad)', 'build and size on the desk'],
    moments: ['an eight-hour workday', 'switching between a laptop and a tablet in one tap', 'typing late at night next to someone sleeping', 'a tidy, cable-free desk'],
    hookExample: 'You touch your keyboard and mouse more than any other gadget you own, so a bad one costs you every day.',
  },
};

const GENERIC: CategoryPlay = {
  noun: 'product',
  buyerCares: ['the main job it does and how well', 'ease of use and setup', 'build and durability', 'size and convenience', 'what comes in the box', 'compatibility'],
  moments: ['a busy morning', 'a weekend project', 'a gift that actually gets used'],
  hookExample: 'This is one of those small upgrades you notice every single day.',
};

/** Broad types (office gear, power, smart home, audio) cover several things; pick the right noun for the narrator. */
function refineNoun(typeId: string | null, title: string, base: string): string {
  const t = title.toLowerCase();
  if (typeId === 'power') {
    if (/\bbatter(?:y|ies)\b/.test(t) && !/charger|power bank|station/.test(t)) return 'batteries';
    if (/power bank|portable charger|battery pack/.test(t)) return 'power bank';
    if (/power station|solar generator/.test(t)) return 'power station';
    if (/charging station|charging dock|charging stand/.test(t)) return 'charging station';
    return 'charger';
  }
  if (typeId === 'smart_home') {
    const m = t.match(/\b(smart plug|plug|outlet|bulb|light strip|lock|thermostat|switch|sensor|robot vacuum|vacuum|air purifier|purifier|scale|hub|power strip)\b/);
    if (m) return /^smart /.test(m[1]) || /vacuum|purifier/.test(m[1]) ? m[1] : `smart ${m[1]}`;
  }
  if (typeId === 'speaker' && /\bspeakers\b/.test(t)) return 'speakers';
  if (typeId !== 'office_gear') return base;
  if (/keyboard and mouse|keyboard & mouse|combo/.test(t)) return 'keyboard and mouse combo';
  if (/keyboard/.test(t)) return 'keyboard';
  if (/\bmouse\b|trackball/.test(t)) return 'mouse';
  if (/dock|hub/.test(t)) return 'hub';
  if (/stand|arm|riser/.test(t)) return 'stand';
  if (/desk/.test(t)) return 'desk';
  if (/chair/.test(t)) return 'chair';
  return base;
}

export interface ProductKind { typeId: string | null; play: CategoryPlay }

export function productKind(title: string, breadcrumb?: string | string[]): ProductKind {
  const cls = classifyProduct(title, { breadcrumb });
  const typeId = cls.confidence === 'high' ? cls.typeId : null;
  const base = (typeId && PLAYS[typeId]) || GENERIC;
  return { typeId, play: { ...base, noun: refineNoun(typeId, title, base.noun) } };
}

export function playbookBlock(title: string, breadcrumb?: string | string[]): string {
  const { play } = productKind(title, breadcrumb);
  return `WHAT BUYERS OF THIS ${play.noun.toUpperCase()} CARE ABOUT (cover them in roughly this order, using ONLY what the product data confirms; skip any the data does not mention):
${play.buyerCares.map((c, i) => `${i + 1}. ${c}`).join('\n')}
Real-life moments that fit this product type: ${play.moments.join('; ')}.
Hook spirit (tone and structure only; never copy its wording or details, use this product's own facts): "${play.hookExample}"
Talk about this product as a ${play.noun}. Never borrow parts or specs from other product types (no RAM or processor talk for a keyboard, no battery talk for a wired device) unless the product data lists them.`;
}
