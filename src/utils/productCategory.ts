/**
 * Category-aware review blueprints.
 * System v4 keeps the same 10-section rhythm (hook → promise → 4 body beats →
 * lightning → honest → value → verdict). Only the body beats change so a sensor
 * light is not reviewed like a laptop.
 */

export type TechCategory =
  | 'computing'
  | 'mobile'
  | 'wearable'
  | 'tv_display'
  | 'audio'
  | 'smart_home'
  | 'camera'
  | 'networking'
  | 'power'
  | 'gaming'
  | 'appliance'
  | 'general_gadget';

export interface CategoryHeroBeat {
  name: string;
  job: string;
}

export interface CategoryBlueprint {
  id: TechCategory;
  label: string;
  spokenNoun: string;
  doNotFrameAs: string;
  hero1: CategoryHeroBeat;
  hero2: CategoryHeroBeat;
  hero3: CategoryHeroBeat;
  extras: CategoryHeroBeat;
  featureBankCategories: string;
  sellingNotes: string;
  fallbackCeiling: string;
  fallbackNotFor: string;
}

export const CATEGORY_BLUEPRINTS: Record<TechCategory, CategoryBlueprint> = {
  computing: {
    id: 'computing',
    label: 'laptop / PC / mini PC',
    spokenNoun: 'computer',
    doNotFrameAs: '',
    hero1: {
      name: 'Core Performance',
      job: 'Processor model and real-world execution speed. Ground in everyday responsiveness within the performance ceiling. Never overclaim gaming or heavy workloads for budget hardware. Describe integrated graphics as integrated graphics, never as a graphics card.',
    },
    hero2: {
      name: 'Memory & Storage Reality',
      job: 'RAM capacity and solid-state storage responsiveness. Multitasking headroom and upgrade reality (if not upgradeable, explain that clearly as a limitation).',
    },
    hero3: {
      name: 'Display, Build & Visuals',
      job: 'Screen size, resolution, panel clarity, chassis feel, weight, and port selection for everyday plug-and-play.',
    },
    extras: {
      name: 'Daily-Use Extras',
      job: 'Keyboard typing feel, touchpad, webcam, speakers, Wi-Fi, and biometric or convenience features if present in the brief.',
    },
    featureBankCategories: 'cpu/ram/storage/display/port/build/battery/os/bundle/other',
    sellingNotes: 'Only mention RAM upgrade, discrete GPU, or keyboard if those specs exist in the data.',
    fallbackCeiling: 'Everyday browsing, documents, calls, and streaming. Not a workstation.',
    fallbackNotFor: 'People who need discrete-GPU gaming or heavy video export unless the brief proves that hardware.',
  },
  mobile: {
    id: 'mobile',
    label: 'smartphone / tablet',
    spokenNoun: 'phone',
    doNotFrameAs: 'Do not talk about laptop RAM slots, keyboards, or discrete graphics cards.',
    hero1: {
      name: 'Everyday Speed & Software',
      job: 'Chip, software experience, and how snappy it feels for apps, camera launch, and multitasking. Stay inside the brief. Never invent benchmark scores.',
    },
    hero2: {
      name: 'Screen, Cameras & Sound',
      job: 'Display size and quality, main cameras if listed, and speaker or headphone behavior for daily use.',
    },
    hero3: {
      name: 'Battery & Charging',
      job: 'Stated battery size or hours, charging speed or standard, and what a full day of use looks like for the core buyer.',
    },
    extras: {
      name: 'Build, Network & Extras',
      job: 'Build feel, water rating if listed, 5G or Wi-Fi, biometrics, stylus or accessories, and in-box items.',
    },
    featureBankCategories: 'chip/display/camera/battery/charging/build/network/software/bundle/other',
    sellingNotes: 'Review it as a phone or tablet a person holds all day, not as a PC.',
    fallbackCeiling: 'Solid daily phone or tablet use: apps, photos, video, and calls.',
    fallbackNotFor: 'Buyers who need flagship camera systems or gaming-phone thermals unless the data supports that.',
  },
  wearable: {
    id: 'wearable',
    label: 'smartwatch / fitness band / glasses',
    spokenNoun: 'watch',
    doNotFrameAs: 'Do not use laptop sections (processor cores, RAM, SSD, keyboard, webcam).',
    hero1: {
      name: 'On-Wrist Experience',
      job: 'How it feels to wear, screen readability outdoors, and the daily glance experience. Size, weight, and strap if listed.',
    },
    hero2: {
      name: 'Health, Fitness & Tracking',
      job: 'Sensors and tracking the listing actually includes (heart rate, sleep, GPS, SpO2). Translate each into a real morning or workout scenario. Do not invent medical accuracy.',
    },
    hero3: {
      name: 'Battery, Charging & Notifications',
      job: 'Stated battery life, charging method, and how well it handles calls, texts, or app alerts if those features exist.',
    },
    extras: {
      name: 'Apps, Water Rating & Pairing',
      job: 'Phone compatibility, water or sweat rating, extra watch faces or apps, and setup friction from the brief.',
    },
    featureBankCategories: 'display/sensors/battery/water/compatibility/build/gps/bundle/other',
    sellingNotes: 'Write for someone checking their wrist, not sitting at a desk.',
    fallbackCeiling: 'Daily notifications, activity tracking, and glanceable info for the listed sensors.',
    fallbackNotFor: 'People who need clinical-grade health devices or full smartphone replacement unless claimed in the data.',
  },
  tv_display: {
    id: 'tv_display',
    label: 'TV / monitor / projector',
    spokenNoun: 'screen',
    doNotFrameAs: 'Do not review this as a laptop. No RAM slots, no keyboard, no webcam-as-hero unless it is a monitor with a webcam in the brief.',
    hero1: {
      name: 'Picture Quality',
      job: 'Size, resolution, panel type, brightness or HDR if listed, and what sports, movies, or desktop work look like on it.',
    },
    hero2: {
      name: 'Motion, Gaming & Inputs',
      job: 'Refresh rate, HDMI ports, VRR or ALLM if listed, and living-room or desk placement. Skip anything not in the brief.',
    },
    hero3: {
      name: 'Sound, Smart OS & Daily Use',
      job: 'Built-in speakers honestly, smart platform or apps if it is a TV, remote or OSD, and everyday living-room or office use.',
    },
    extras: {
      name: 'Design, Mounting & Extras',
      job: 'Bezel, stand or wall-mount, viewing angles, and extra features like a soundbar mode or USB if present.',
    },
    featureBankCategories: 'panel/size/resolution/hdr/refresh/ports/os/audio/build/bundle/other',
    sellingNotes: 'Write for someone sitting on a couch or at a desk looking at a screen on the wall.',
    fallbackCeiling: 'Clear everyday viewing for the stated resolution and size.',
    fallbackNotFor: 'Buyers hunting reference-grade color or cinematic audio unless the listing supports it.',
  },
  audio: {
    id: 'audio',
    label: 'headphones / earbuds / speaker / soundbar',
    spokenNoun: 'audio gear',
    doNotFrameAs: 'Do not talk about laptop displays, RAM, or discrete GPUs.',
    hero1: {
      name: 'Sound Character',
      job: 'What the listing and reviews say about bass, clarity, and volume. Translate into commuting, calls, or living-room listening. Do not invent lab measurements.',
    },
    hero2: {
      name: 'Comfort, Fit & Controls',
      job: 'Fit, ear tips or headband, weight, and physical or touch controls for real hours of wear or placement in a room.',
    },
    hero3: {
      name: 'Noise Handling, Battery & Wireless',
      job: 'ANC or transparency if listed, battery hours, Bluetooth version or multipoint, and charging case if it is true wireless.',
    },
    extras: {
      name: 'Calls, App & Extras',
      job: 'Mic quality claims from data, companion app EQ, water rating, and what is in the box.',
    },
    featureBankCategories: 'drivers/anc/battery/bluetooth/fit/mic/app/water/bundle/other',
    sellingNotes: 'Write for ears and commutes, not for a computer spec sheet.',
    fallbackCeiling: 'Daily listening and calls at the quality the listing can honestly support.',
    fallbackNotFor: 'Studio engineers needing flat reference monitoring unless the product is sold as that.',
  },
  smart_home: {
    id: 'smart_home',
    label: 'smart light / plug / camera / sensor / hub',
    spokenNoun: 'smart home gadget',
    doNotFrameAs: 'Never use laptop or PC review language (RAM, SSD, keyboard, integrated graphics, webcam-as-laptop-feature). This is a home device.',
    hero1: {
      name: 'What It Does in a Real Room',
      job: 'The actual job in a hallway, bedroom, porch, or kitchen. Detection range, brightness, color, or switching behavior from the brief. Paint a specific room, not a spec table.',
    },
    hero2: {
      name: 'Setup, App & Voice Control',
      job: 'How you install it, which app or hub it needs, Wi-Fi or Matter or Zigbee if listed, and Alexa / Google / HomeKit only if the data says so.',
    },
    hero3: {
      name: 'Schedules, Sensors & Daily Automation',
      job: 'Timers, motion or contact sensing, scenes, and whether it actually saves steps for the core buyer. Stay inside listed features.',
    },
    extras: {
      name: 'Build, Power & Reliability Notes',
      job: 'Power source (bulb, battery, USB, mains), weather rating if outdoor, brightness or wattage, and any pairing limits from the brief.',
    },
    featureBankCategories: 'brightness/color/sensor/protocol/app/voice/power/weather/bundle/other',
    sellingNotes: 'A sensor light should feel like a home-automation review: motion, dusk-to-dawn, app, install. Not CPU and RAM.',
    fallbackCeiling: 'Convenient lighting or sensing for the listed room and protocol.',
    fallbackNotFor: 'People who need a full security system or pro lighting rig unless that is what the listing is.',
  },
  camera: {
    id: 'camera',
    label: 'camera / webcam / drone / action cam',
    spokenNoun: 'camera',
    doNotFrameAs: 'Do not review this as a laptop.',
    hero1: {
      name: 'Image & Video Quality',
      job: 'Sensor or resolution, photo and video modes listed, and what travel or desk or vlog footage should look like on paper.',
    },
    hero2: {
      name: 'Stabilization, Audio & Handling',
      job: 'Stabilization, mics, flip screen, and how it handles in the intended scenario (desk calls, travel, drone flight time if listed).',
    },
    hero3: {
      name: 'Battery, Storage & Connectivity',
      job: 'Battery, memory cards or internal storage, Wi-Fi or USB, and charging.',
    },
    extras: {
      name: 'Kit, Durability & Extras',
      job: 'Weather sealing, mounts, bundled accessories, and software if present.',
    },
    featureBankCategories: 'sensor/resolution/stabilization/battery/storage/audio/build/bundle/other',
    sellingNotes: 'Write for someone capturing a moment, not running spreadsheets.',
    fallbackCeiling: 'Clear everyday photo or video for the stated resolution.',
    fallbackNotFor: 'Cinema-camera buyers unless the hardware is sold at that level.',
  },
  networking: {
    id: 'networking',
    label: 'router / mesh / extender',
    spokenNoun: 'network device',
    doNotFrameAs: 'Do not use laptop RAM/GPU framing.',
    hero1: {
      name: 'Coverage & Speed Class',
      job: 'Wi-Fi generation, advertised coverage or streams, and who in a home this is sized for. Do not invent speed-test numbers.',
    },
    hero2: {
      name: 'Setup, App & Security',
      job: 'App setup, ethernet ports, parental controls or VPN if listed, and guest network basics.',
    },
    hero3: {
      name: 'Reliability in a Real Home',
      job: 'Mesh hops, wall penetration as buyers report, device limits if stated, and backhaul if listed.',
    },
    extras: {
      name: 'Ports, Design & Extras',
      job: 'LAN ports, USB, size, and extra features from the brief.',
    },
    featureBankCategories: 'wifi/coverage/ports/app/security/mesh/bundle/other',
    sellingNotes: 'Write for a household that wants fewer dead zones.',
    fallbackCeiling: 'Whole-home or room coverage at the Wi-Fi class listed.',
    fallbackNotFor: 'Enterprise network admins needing rack gear.',
  },
  power: {
    id: 'power',
    label: 'charger / power bank / UPS',
    spokenNoun: 'charger',
    doNotFrameAs: 'Do not review this as a computer.',
    hero1: {
      name: 'Power Delivery in Real Life',
      job: 'Wattage, ports, and which phones, laptops, or earbuds it can actually feed according to the listing.',
    },
    hero2: {
      name: 'Size, Heat & Travel',
      job: 'Size, fold-flat prongs, travel weight, and heat or safety notes from the data.',
    },
    hero3: {
      name: 'Capacity, Cables & Multi-Device',
      job: 'mAh or Wh if a bank, how many devices at once, and whether cables are included.',
    },
    extras: {
      name: 'Safety, Standards & Extras',
      job: 'GaN, PD, PPS, certifications if listed, and display or extras.',
    },
    featureBankCategories: 'wattage/ports/capacity/gan/pd/safety/bundle/other',
    sellingNotes: 'Write for someone packing a bag or clearing a nightstand of bricks.',
    fallbackCeiling: 'Charges the device classes listed at the stated wattage.',
    fallbackNotFor: 'People who need to power a full workstation unless wattage supports it.',
  },
  gaming: {
    id: 'gaming',
    label: 'console accessory / controller / gaming peripheral',
    spokenNoun: 'gaming gear',
    doNotFrameAs: 'Only discuss laptop internals if this product is actually a gaming laptop.',
    hero1: {
      name: 'Feel in the Hands',
      job: 'Ergonomics, switches or sticks, latency claims from the brief, and the games or platforms listed.',
    },
    hero2: {
      name: 'Features That Change Play',
      job: 'Wireless, RGB if relevant, extra buttons, headset jack, or software from the data.',
    },
    hero3: {
      name: 'Battery, Build & Compatibility',
      job: 'Battery, durability notes, and PC / console / mobile compatibility.',
    },
    extras: {
      name: 'Software & Extras',
      job: 'Companion software, carrying case, and extras in the box.',
    },
    featureBankCategories: 'switches/wireless/battery/platform/software/build/bundle/other',
    sellingNotes: 'Write for play sessions, not office productivity, unless it is a productivity keyboard.',
    fallbackCeiling: 'Comfortable play on the listed platforms.',
    fallbackNotFor: 'Competitive players needing pro-level polling rates unless listed.',
  },
  appliance: {
    id: 'appliance',
    label: 'home appliance / vacuum / kitchen gadget',
    spokenNoun: 'appliance',
    doNotFrameAs: 'Do not use computer spec sections.',
    hero1: {
      name: 'The Job It Does',
      job: 'The household job: cleaning, cooking, air, or water. Capacity, suction, heat, or modes from the brief, in a real-room scenario.',
    },
    hero2: {
      name: 'Daily Effort & Cleanup',
      job: 'Emptying, filters, dishwasher-safe parts, noise as buyers mention, and storage.',
    },
    hero3: {
      name: 'Power, Runtime & Care',
      job: 'Corded vs battery, runtime, replacement parts, and maintenance from the data.',
    },
    extras: {
      name: 'Build, Safety & Extras',
      job: 'Size, attachments, safety cutoffs, and what is in the box.',
    },
    featureBankCategories: 'capacity/power/filters/noise/runtime/attachments/bundle/other',
    sellingNotes: 'Write for a kitchen or living room, not a workstation.',
    fallbackCeiling: 'Handles the listed household job at the stated capacity.',
    fallbackNotFor: 'Commercial kitchens or whole-home pro cleaning unless specified.',
  },
  general_gadget: {
    id: 'general_gadget',
    label: 'tech gadget',
    spokenNoun: 'gadget',
    doNotFrameAs: 'Do not default to laptop language. Infer the real use from the title and brief only.',
    hero1: {
      name: 'What It Actually Is',
      job: 'Name the category in plain English and the one job it does. Ground in a specific daily scene from the brief. Never assume it is a computer.',
    },
    hero2: {
      name: 'The Features That Matter',
      job: 'The top two or three verified features, each tied to a buyer outcome. Skip unrelated computer tropes (RAM, GPU, keyboard) unless those specs are in the brief.',
    },
    hero3: {
      name: 'Living With It',
      job: 'Setup, power, app, size, and the day-two experience for the core buyer.',
    },
    extras: {
      name: 'Compatibility & Extras',
      job: 'What it pairs with, what is in the box, and convenience details from the brief.',
    },
    featureBankCategories: 'function/power/app/build/compat/bundle/other',
    sellingNotes: 'Discover the product type from the data. Never paste a laptop outline onto a random gadget.',
    fallbackCeiling: 'Does the listed job well for the core buyer.',
    fallbackNotFor: 'Buyers who need a different category of device than this one.',
  },
};

export function detectProductCategory(
  title: string,
  extraText: string = ''
): TechCategory {
  const t = `${title} ${extraText}`.toLowerCase();

  if (/\b(smart\s*light|light\s*bulb|led\s*bulb|light\s*strip|night\s*light|motion\s*sensor|sensor\s*light|floodlight|smart\s*plug|smart\s*switch|smart\s*lock|video\s*doorbell|security\s*camera|indoor\s*camera|outdoor\s*camera|thermostat|smart\s*hub|matter\s+hub|zigbee|z-wave|leak\s*sensor|contact\s*sensor|smart\s*bulb|hue\s*bulb|dimmer)\b/.test(t)) {
    return 'smart_home';
  }
  if (/\b(earbuds?|earphones?|headphones?|headset|soundbar|speakers?|bookshelf\s*speakers?|studio\s*monitors?|audio\s*monitors?|near\s*field\s*monitors?|desktop\s*speakers?|powered\s*speakers?|active\s*speakers?|subwoofers?|soundcore|airpods|iem|edifier|sound\s*system|acoustic\s*speakers?|tweeters?|woofers?|turntables?|dac|amplifiers?|home\s*audio|audio|stereo|hi-?fi)\b/i.test(t)) {
    return 'audio';
  }
  if (/\b(smart\s*watch|smartwatch|fitness\s*tracker|fitness\s*band|garmin|fitbit|apple\s*watch|galaxy\s*watch)\b/.test(t)) {
    return 'wearable';
  }
  if (/\b(smart\s*tv|oled\s*tv|qled|television|projector|computer\s*monitor|portable\s*monitor)\b/.test(t) || (/\bmonitor\b/.test(t) && !/\b(studio|audio|near\s*field|speaker|sound)\b/.test(t))) {
    return 'tv_display';
  }
  if (/\b(iphone|smartphone|android\s*phone|galaxy\s*s\d|pixel\s*\d|tablet|ipad)\b/.test(t) && !/\b(case|cover|charger|cable|screen\s*protector)\b/.test(t)) {
    return 'mobile';
  }
  if (/\b(laptop|notebook|chromebook|ultrabook|macbook|mini\s*pc|desktop|tower\s*pc|all-in-one)\b/.test(t) && !/\b(stand|cooler|bag|sleeve|desk)\b/.test(t)) {
    return 'computing';
  }
  if (/\b(webcam|action\s*cam|gopro|mirrorless|dslr|drone|gimbal)\b/.test(t)) {
    return 'camera';
  }
  if (/\b(mesh\s*wifi|wi-?fi\s*6|wi-?fi\s*7|router|range\s*extender|access\s*point)\b/.test(t)) {
    return 'networking';
  }
  if (/\b(power\s*bank|gan\s*charger|usb-c\s*charger|wall\s*charger|charging\s*station|ups)\b/.test(t)) {
    return 'power';
  }
  if (/\b(controller|gamepad|gaming\s*mouse|mechanical\s*keyboard|racing\s*wheel|ps5|xbox\s*controller)\b/.test(t)) {
    return 'gaming';
  }
  if (/\b(vacuum|air\s*fryer|air\s*purifier|humidifier|coffee\s*maker|blender|instant\s*pot)\b/.test(t)) {
    return 'appliance';
  }
  if (/\b(laptop|pc|intel|ryzen|notebook)\b/.test(t)) {
    return 'computing';
  }
  return 'general_gadget';
}

export function getCategoryBlueprint(title: string, extraText?: string): CategoryBlueprint {
  return CATEGORY_BLUEPRINTS[detectProductCategory(title, extraText || '')];
}
