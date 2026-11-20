// Demo: YouTube search-demand scores for a few real product names.
// Run: npx tsx scripts/yt_demand_demo.ts
import { scoreYouTubeDemand, extractBrandModel } from '../src/utils/youtubeDemand';

const samples: Array<{ title: string; brand?: string; price?: number }> = [
  { title: 'Lenovo IdeaPad Slim 3 15.6" FHD Laptop, AMD Ryzen 5 7520U, 8GB RAM, 512GB SSD', brand: 'Lenovo', price: 449 },
  { title: 'JBL Charge 6 - Portable Bluetooth Speaker, Waterproof', brand: 'JBL', price: 179.95 },
  { title: 'Laptop Computer New, 16GB RAM 512GB SSD, 15.6 inch FHD', brand: 'ACEMAGIC', price: 259 },
  { title: 'HP 2027 Everyday Laptop, 15.6" HD, Intel Core i3', brand: 'HP', price: 399 },
  { title: '15 Laptop AI, 16GB RAM, 1TB SSD, Windows 11', price: 329 },
  { title: 'Edifier R1280T Powered Bookshelf Speakers', brand: 'Edifier', price: 119.99 },
  { title: 'Dell Inspiron 15 3520 Laptop, 15.6" FHD 120Hz', brand: 'Dell', price: 499 },
  { title: 'Apple MacBook Air 13-inch Laptop with M4 chip', brand: 'Apple', price: 849 },
  { title: 'Acer Chromebook Spin 314 CP314-2HN-30V1 Convertible Laptop', brand: 'Acer', price: 299 },
  { title: 'Lenovo Laptop V15, AMD Ryzen 3 7320U, 16GB DDR5', brand: 'Lenovo', price: 379 },
  { title: 'HP 14 14" Ultra-Light Laptop, Intel N150, 4GB RAM', brand: 'HP', price: 199 },
];

(async () => {
  for (const s of samples) {
    const bm = extractBrandModel(s.title, s.brand);
    const d = await scoreYouTubeDemand(s);
    console.log(`${String(d.score).padStart(3)}  ${s.title.slice(0, 55).padEnd(55)}  query="${d.queryName || bm?.name || '-'}"  p=${d.productMatches} r=${d.reviewMatches} t=${d.topicMatches}${d.topicQuery ? ` (${d.topicQuery})` : ''}${d.skip ? `  SKIP: ${d.skip}` : ''}`);
  }
  process.exit(0);
})();
