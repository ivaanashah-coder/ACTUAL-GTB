// What each real business around Coolidge Corner actually is, so its room looks like that kind of place
// inside (interior.ts) and sells what it sells (robbery.ts). Names are as in public/world/showcase.json
// (Overture Maps places). Types were checked against each business's own listings and local coverage
// (BU Today's Coolidge Corner guides, Brookline Patch, OpenTable, Toast menus, store websites), Dec 2026.
// Menus list real dishes where the business's own menu was found; otherwise typical ones for its type.

export type ShopType =
  // food and drink
  | 'pizza' | 'sushi' | 'hibachi' | 'noodles' | 'chinese' | 'korean' | 'icecream' | 'bakery' | 'bagels' | 'deli'
  | 'burger' | 'tacos' | 'middleeast' | 'creperie' | 'juice' | 'restaurant' | 'indian' | 'seafood'
  | 'coffee' | 'bubbletea' | 'teahouse' | 'pub' | 'winebar'
  // shops
  | 'phone' | 'clothing' | 'comics' | 'games' | 'shoes' | 'jewelry' | 'books' | 'stationery' | 'gifts' | 'toys'
  | 'eyewear' | 'mattress' | 'lighting' | 'gallery' | 'pharmacy' | 'office' | 'photo'
  // markets
  | 'grocery' | 'liquor' | 'oils' | 'vitamins'
  // services and banks
  | 'bank' | 'post' | 'cleaners' | 'tailor' | 'eyedoctor' | 'travel'
  // salons and fitness
  | 'hair' | 'nails' | 'spa' | 'gym' | 'pilates' | 'barre' | 'yoga';

const BY_NAME: Record<string, ShopType> = {
  // bars
  'Coolidge Corner Clubhouse': 'pub', "Grainne O'Malley's Tavern": 'pub', 'Corrib Pub Restaurant': 'pub', 'Bar Lunette': 'winebar',
  // food
  "Rami's": 'middleeast', 'Pure Cold Press': 'juice', "Jin's Fine Asian Cuisine Sushi Bar": 'sushi', 'BOTTEGA Fiorentina': 'restaurant',
  'J.P. Licks': 'icecream', 'Osaka Japanese Sushi & Steak House': 'hibachi', 'Mecha Noodle Bar': 'noodles', OTTO: 'pizza',
  'PLNT Burger': 'burger', 'The Upper Crust Pizzeria': 'pizza', 'Taco Bell': 'tacos', "Lee's Burgers": 'burger', "Michael's Deli": 'deli',
  'Lan Feast 宴蘭': 'chinese', 'Prairie Fire': 'restaurant', Olba: 'middleeast', 'Royaltea Brookline': 'bubbletea', 'Bab Korean Bistro': 'korean',
  'Party Favors - A Family Tradition': 'bakery', 'Seven Subs': 'deli', 'Hamilton Restaurant & Bar': 'restaurant', BELL86: 'korean',
  'When Pigs Fly': 'bakery', 'Fugakyu Japanese Cuisine': 'sushi', 'LaMei Hot Pot': 'noodles', 'Pho Lemongrass': 'noodles',
  "Bruegger's Bagels": 'bagels', 'Dumpling Daughter': 'chinese', 'Flake Bakery': 'bakery', 'Los Amigos Taqueria': 'tacos',
  'Zaftigs Delicatessen': 'deli', 'Maruichi Select': 'grocery', "Jimmy John's": 'deli', 'Paris Creperie': 'creperie',
  'MAGURO Sushi Thai Ramen': 'sushi', 'U Sushi': 'sushi', 'Miraku Boston': 'sushi', 'Mr. Sushi': 'sushi', "McDonald's": 'burger',
  'Curry House': 'indian', 'Shaking Crab': 'seafood', 'Pizzeria Dante': 'pizza', Kawa: 'sushi', "Chef Chow's House": 'chinese',
  Tsunami: 'sushi', 'Boca Grande Taqueria': 'tacos', 'Finale Park Plaza': 'bakery', Zenna: 'noodles', "Shah's Halal Food": 'middleeast',
  'Shawarma King': 'middleeast', 'Cupcake Therapy (pre-orders Only)': 'bakery',
  // cafes
  Starbucks: 'coffee', 'Gen Sou En': 'teahouse', 'Temptations Cafe': 'coffee', 'one zo': 'bubbletea', "Dunkin'": 'coffee',
  'BARE Blends': 'juice', "Peet's Coffee & Tea": 'coffee', 'Purple mango': 'juice', "Victor's Cafe": 'coffee',
  // shops
  'At&t Store': 'phone', AT_T: 'phone', 'T-Mobile': 'phone', Verizon: 'phone', RadioShack: 'phone', 'Fire Opal': 'jewelry',
  'Buffalo Exchange': 'clothing', 'New England Comics': 'comics', "Friar Tuck's Comics & Collectibles": 'comics', GameStop: 'games',
  Topdrawer: 'stationery', 'Paper Source': 'stationery', 'SS Pierce Building': 'office', 'Arcade Building-Brookline, Ma': 'office',
  'Coolidge Corner Info': 'office', 'SS Roofing Boston': 'office', 'Simons Shoes': 'shoes', 'SAS Shoes': 'shoes', 'Downtown Shooz': 'shoes',
  'Thrifty Threads': 'clothing', 'Mint Julep': 'clothing', 'Tiny Hanger': 'clothing', 'Second Time Around': 'clothing',
  'Lady Grace Stores Inc': 'clothing', 'Vintage Jewelry and Modern Boutique': 'jewelry', 'CVS Pharmacy': 'pharmacy',
  'Mattress Firm': 'mattress', "Walter's Jewelry": 'jewelry', 'Goldsmith Co.': 'jewelry', Teehee: 'gifts', 'Wild Goose Chase': 'gifts',
  LensCrafters: 'eyewear', 'Brookline Booksmith': 'books', 'Praise Shadows Art Gallery': 'gallery', 'Magic Beans - Brookline': 'toys',
  "Neena's Lighting": 'lighting', 'School Portraits by Lisa': 'photo',
  // markets and pharmacies
  'Maruichi Japanese Food & Deli': 'grocery', "Trader Joe's": 'grocery', 'Coolidge Corner Wine & Spirits': 'liquor', 'VOM FASS Brookline': 'oils',
  'Vitamin World': 'vitamins', 'GPS Wine & Spirits': 'liquor', 'Brookline Grown': 'grocery', 'Allium Market': 'grocery',
  Cvs: 'pharmacy', 'CVS Beauty': 'pharmacy',
  // services and banks
  'The UPS Store': 'post', 'United States Postal Service': 'post', 'UPS Access Point location': 'post', 'RushMyPassport in FedEx Office': 'post',
  'Paddy Kalish OD': 'eyedoctor', 'Contact Eye Care': 'eyedoctor', 'Zipper Hospital': 'tailor', 'Harvard Cleaners': 'cleaners',
  'Dependable Cleaners': 'cleaners', 'Boston International Travel': 'travel',
  Citizens: 'bank', 'Brookline Bank': 'bank', 'Santander Bank Branch': 'bank', 'Chase Bank': 'bank', 'Century Bank': 'bank',
  'Webster Bank': 'bank', 'Boston Private': 'bank',
  // salons
  'Nail Monster': 'nails', 'Dellaria Salon': 'hair', 'Giovanni Hair Design': 'hair', 'European Wax Center': 'spa', 'MiniLuxe Academy': 'nails',
  Supercuts: 'hair', 'Emme Lash Bar': 'spa', 'Brookline Natural Nail': 'nails', Bellacquer: 'nails', 'Millennium Nails': 'nails',
  'The Beauty Studio': 'spa', 'Maksou Dry Cut': 'hair', 'Dream Salon': 'hair', 'Amazing Lash Studio': 'spa', Wavelengths: 'hair',
  ThreadAway: 'spa', "J Earleys' Hair": 'hair', 'Skin With Care': 'spa', "Michael's Salon": 'hair', 'Beauty Master Salon and Supply': 'hair',
  'Alexander Salon': 'hair',
  // fitness
  'Boston Body Pilates': 'pilates', 'Club Pilates': 'pilates', 'Boston Yoga Union - Coolidge': 'yoga', 'Healthworks Coolidge Corner': 'gym',
  'Body & Brain Yoga Tai Chi': 'yoga', 'Pure Barre Brookline': 'barre', 'Down Under Yoga': 'yoga', 'Get in Shape for Women': 'gym',
  'Bodyscapes Fitness': 'gym', 'Dahn Yoga & Healing': 'yoga', 'Modern Pilates': 'pilates', 'Pilates of Brookline': 'pilates',
};
BY_NAME['AT&T'] = 'phone';

/** fallback when a business isn't in the list (a newer data release): from its broad kind */
const BY_KIND: Record<string, ShopType> = {
  food: 'restaurant', cafe: 'coffee', bar: 'pub', market: 'grocery', pharmacy: 'pharmacy', shop: 'gifts', salon: 'hair', fitness: 'gym', bank: 'bank', service: 'post',
};

export function shopType(name: string, kind: string): ShopType { return BY_NAME[name] ?? BY_KIND[kind] ?? 'gifts'; }

/** menu board lines: real dishes for the places whose menus were found, typical ones for the rest */
const MENU_BY_NAME: Record<string, string[]> = {
  'Bab Korean Bistro': ['BIBIM BAB', 'SOONDUBU STEW', 'YANGNYEOM WINGS'],
  'Hamilton Restaurant & Bar': ['BONE-IN WINGS', 'BEACON ST BURGER', 'CRAFT BEERS'],
  'Temptations Cafe': ['STRAWBERRY BANANA', 'SOUTHWESTERN TURKEY', 'BREAKFAST SANDWICH'],
  'Paris Creperie': ['SAVORY CREPES', 'SWEET CREPES', 'NUTELLA FROZEN'],
  "Michael's Deli": ['CORNED BEEF', 'PASTRAMI ON RYE', 'EGG & CHEESE BAGEL'],
  'Zaftigs Delicatessen': ['REUBEN', 'MATZO BALL SOUP', 'LATKES'],
  "Lee's Burgers": ['HAMBURGER', 'CHEESEBURGER', 'FRIES'],
  'Gen Sou En': ['MATCHA', 'PORK GYOZA', 'ONIGIRI'],
  'The Upper Crust Pizzeria': ['THE HARVARD STREET', 'MARGHERITA', 'BY THE SLICE'],
  'J.P. Licks': ['ICE CREAM', 'FROZEN YOGURT', 'CAKES'],
  "Rami's": ['FALAFEL', 'SHAWARMA', 'HUMMUS'],
  Olba: ['HUMMUS', 'FALAFEL PLATTER', 'BATATA HARRA'],
  BELL86: ['KOREAN TAPAS', 'KIMCHI PANCAKE', 'BULGOGI'],
  'Osaka Japanese Sushi & Steak House': ['HIBACHI STEAK', 'HIBACHI CHICKEN', 'SUSHI ROLLS'],
  'Coolidge Corner Clubhouse': ['WINGS', 'BURGERS', 'THE GAME ON TV'],
};
const MENU_BY_TYPE: Partial<Record<ShopType, string[]>> = {
  pizza: ['CHEESE PIZZA', 'PEPPERONI', 'BY THE SLICE'], sushi: ['SALMON NIGIRI', 'SPICY TUNA ROLL', 'MISO SOUP'],
  noodles: ['RAMEN', 'PHO', 'DUMPLINGS'], chinese: ['DUMPLINGS', 'MAPO TOFU', 'SCALLION PANCAKE'], korean: ['BIBIMBAP', 'BULGOGI', 'KIMCHI'],
  icecream: ['ICE CREAM', 'SUNDAES', 'MILKSHAKES'], bakery: ['CROISSANTS', 'BREAD', 'CUPCAKES'], bagels: ['BAGELS', 'CREAM CHEESE', 'COFFEE'],
  deli: ['SUBS', 'SANDWICHES', 'CHIPS'], burger: ['BURGERS', 'FRIES', 'SHAKES'], tacos: ['TACOS', 'BURRITOS', 'QUESADILLAS'],
  middleeast: ['SHAWARMA', 'FALAFEL', 'HUMMUS'], juice: ['COLD-PRESSED JUICE', 'SMOOTHIES', 'ACAI BOWLS'], indian: ['CHICKEN TIKKA', 'SAAG PANEER', 'NAAN'],
  seafood: ['CAJUN CRAB', 'SHRIMP', 'CORN & POTATOES'], restaurant: ['SPECIALS', 'SOUP OF THE DAY', 'DESSERT'], creperie: ['CREPES', 'SMOOTHIES', 'COFFEE'],
  coffee: ['ESPRESSO', 'LATTE', 'MUFFINS'], bubbletea: ['MILK TEA', 'FRUIT TEA', 'TAPIOCA PEARLS'], teahouse: ['GREEN TEA', 'MATCHA', 'MOCHI'],
  pub: ['DRAFT BEERS', 'FISH & CHIPS', 'WINGS'], winebar: ['WINE BY THE GLASS', 'CHEESE BOARD', 'COCKTAILS'], hibachi: ['HIBACHI', 'SUSHI', 'TEMPURA'],
};
export function shopMenu(name: string, t: ShopType) { return MENU_BY_NAME[name] ?? MENU_BY_TYPE[t] ?? null; }

/** what you can buy from the clerk: what, price, health it gives (null: nothing to eat here) */
export const BUY: Partial<Record<ShopType, [string, number, number]>> = {
  pizza: ['a slice of pizza', 4, 25], sushi: ['a sushi roll', 10, 40], hibachi: ['a hibachi dinner', 22, 60], noodles: ['a bowl of noodles', 14, 50],
  chinese: ['a plate of dumplings', 11, 45], korean: ['a bibimbap', 15, 50], icecream: ['an ice cream cone', 6, 20], bakery: ['a pastry', 4, 15],
  bagels: ['a bagel with cream cheese', 4, 18], deli: ['a sandwich', 11, 40], burger: ['a burger and fries', 10, 45], tacos: ['two tacos', 8, 35],
  middleeast: ['a falafel wrap', 9, 40], creperie: ['a crepe', 9, 30], juice: ['a smoothie', 8, 25], restaurant: ['dinner', 24, 60], indian: ['a curry', 16, 50],
  seafood: ['a bag of crab', 28, 60], coffee: ['a coffee and a muffin', 7, 30], bubbletea: ['a bubble tea', 6, 15], teahouse: ['a pot of tea', 6, 15],
  pub: ['a burger and a soda', 15, 50], winebar: ['a cheese board', 16, 35], grocery: ['a sandwich and a drink', 9, 35], liquor: ['a soda', 2, 8],
  oils: ['a bottle of olive oil', 18, 5], vitamins: ['a protein bar', 3, 12], pharmacy: ['a first aid kit', 40, 100], gym: ['a protein shake', 6, 25],
  pilates: ['a bottle of water', 2, 8], barre: ['a bottle of water', 2, 8], yoga: ['a herbal tea', 3, 10], phone: ['a phone charger', 15, 0],
  comics: ['a comic book', 4, 0], games: ['a video game', 60, 0], books: ['a paperback', 12, 0], stationery: ['a notebook', 14, 0], gifts: ['a gift', 18, 0],
  toys: ['a toy', 15, 0], clothing: ['a T-shirt', 15, 0], shoes: ['shoe polish', 8, 0], jewelry: ['a pair of earrings', 45, 0], eyewear: ['sunglasses', 30, 0],
  lighting: ['a light bulb', 6, 0], gallery: ['a postcard', 2, 0], mattress: ['a pillow', 30, 0], office: ['a coffee', 2, 10], photo: ['a print', 10, 0],
  post: ['a box of envelopes', 5, 0], cleaners: ['a lint roller', 4, 0], tailor: ['a sewing kit', 8, 0], eyedoctor: ['contact lens solution', 9, 0],
  travel: ['a travel pillow', 15, 0],
};
