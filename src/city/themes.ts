/** What a process is about, read from its classification and its name. It only
 * chooses a look (materials, rooftop object, neighbours): no figure depends on it. */

export const THEMES = [
  'energy', 'fuel', 'metal', 'chemistry', 'electronics', 'construction', 'transport',
  'wood', 'farm', 'food', 'textile', 'water', 'waste', 'services',
] as const;
export type Theme = (typeof THEMES)[number];

// First match wins: "electronics waste" is waste, "wood heating" is fuel.
const THEME_WORDS: [Theme, RegExp][] = [
  ['waste', /waste|landfill|landfarm|incinerat|recycl|sewage|sewerage|deposit|disposal|impoundment|remediation|d[ée]chet|recovery/i],
  ['electronics', /electronic|computer|semiconductor|optical|software|telecom/i],
  ['energy', /electric|photovolt|wind power|power plant|power generation|nuclear|energy|[ée]nergie/i],
  ['transport', /transport|vehicle|motorcycle|bicycle|railway|shipping|\bships?\b|aircraft|spacecraft|freight|logisti|warehous/i],
  ['fuel', /\boil\b(?! seed)|\bgas\b|gases|fuel|coal|coke|petrol|heat|pipeline|steam|combustion|lignite/i],
  ['food', /food|beverage|dairy|meat|preserving|fruit|vegetable|bakery|grain mill|sugar|starch|aliment|cuisin|recipe|consumption/i],
  ['farm', /agri|crop|farm|animal|livestock|cattle|poultry|swine|fishing|aquacult|growing|raising|plant production|plant propagation|seed|feed/i],
  ['wood', /wood|forest|silvicult|logging|biomass|paper|board|pulp|printing/i],
  ['textile', /textile|apparel|leather|fibre|clothing|footwear|knit/i],
  ['chemistry', /chemi|plastic|paint|pharma|fertili|pestic|rubber|solvent|polymer/i],
  ['construction', /construct|building|concrete|cement|ceramic|glass|insulation|flooring|ventilation|plaster|brick|clay|civil eng|material/i],
  ['metal', /metal|steel|iron|mineral|mining|mechanical|machin|quarry|compressed air|ores?\b|processing/i],
  ['water', /water|\beau\b/i],
];

export function themeOf(...words: string[]): Theme {
  for (const text of words) {
    const hit = THEME_WORDS.find(([, re]) => re.test(text));
    if (hit) return hit[0];
  }
  return 'services';
}

/** For the plan of the city and the halls. */
export const THEME_COLOURS: Record<Theme, string> = {
  energy: '#e0b040', fuel: '#9a5b45', metal: '#7d93a8', chemistry: '#4fb3a5', electronics: '#7b7fc4', construction: '#d08a55',
  transport: '#5f9bcb', wood: '#a67a48', farm: '#c0503f', food: '#e6a552', textile: '#c27f9a', water: '#58aede', waste: '#8c9a55', services: '#9aa7b0',
};

export const isObsolete = (text: string): boolean =>
  /obsolete|not ?maintained|do not use|deprecated|^x{2,}\s/i.test(text);

export const EMBLEMS = [
  'cooling_tower', 'turbine', 'pylon', 'solar', 'dam', 'battery', 'bulb', 'chimney', 'barrel', 'sphere_tank',
  'flask', 'tanks', 'gear', 'ingot', 'pipe', 'crane', 'bricks', 'house', 'truck_big', 'car_big', 'train', 'plane',
  'ship', 'bike', 'logs', 'paper', 'chip', 'screen', 'dish', 'bin', 'watertower', 'drop', 'silo', 'tractor', 'wheat', 'cow',
  'pig', 'hen', 'fish', 'apple', 'cheese', 'bottle', 'bread', 'shirt', 'hvac',
] as const;
export type Emblem = (typeof EMBLEMS)[number];

const EMBLEM_WORDS: [Emblem, RegExp][] = [
  ['turbine', /\bwind\b|wind power|wind turbine|[ée]olien/i],
  ['solar', /photovolt|solar|\bPV\b|silicon|wafer/i],
  ['cooling_tower', /nuclear|uranium|radioactive|reactor/i],
  ['dam', /hydro ?power|hydro(electric)?\b|reservoir|pumped storage|pumping storage|run-of-river/i],
  ['battery', /batter|accumulator|lithium/i],
  ['plane', /aircraft|airplane|airport|kerosene|helicopter/i],
  ['ship', /ship|barge|tanker|ferry|\bport\b|vessel|boat|canal/i],
  ['train', /train|railway|\brail\b|locomotive|tram|wagon|metro/i],
  ['bike', /bicycle|\bbike|scooter|motorcycle|moped/i],
  ['car_big', /passenger car|\bcars?\b|taxi|automobile/i],
  ['truck_big', /lorry|truck|\bvan\b|\bbus\b|coach|\broad\b|freight|transport/i],
  ['cow', /cow|cattle|beef|\bveal\b|calf|heifer|b[oœ]uf|sheep|lamb|goat/i],
  ['pig', /\bpigs?\b(?! iron)|pork|swine|piglet|\bham\b|sausage/i],
  ['hen', /chicken|poultry|\bhen|broiler|egg|turkey|duck/i],
  ['fish', /\bfish|salmon|trout|tuna|cod\b|shrimp|mussel|seafood/i],
  ['cheese', /cheese|butter|dairy/i],
  ['bottle', /milk|wine|juice|beverage|beer|bottle|\bcider|drink|\boil, refined/i],
  ['bread', /bread|bakery|flour|pasta|cake|biscuit|pizza|sandwich/i],
  ['wheat', /wheat|barley|maize|\brye\b|oats?\b|cereal|rapeseed|straw|\bgrass|\bhay\b|seed|soy|sunflower/i],
  ['apple', /apple|fruit|vegetable|tomato|potato|carrot|bean|pear\b|grape|orange|salad|lettuce|onion/i],
  ['tractor', /tractor|harvest|tillage|sowing|fertilis|fertiliz|slurry|mowing|ploughing|agricultural/i],
  ['shirt', /textile|cotton|yarn|fabric|garment|leather|wool\b|viscose|weaving|knitting/i],
  ['paper', /paper|cardboard|\bboard\b|pulp|printing/i],
  ['logs', /wood|timber|log\b|logs\b|sawn|forest|chips|bark|pellet|plywood|fibreboard|beech|spruce|\boak\b/i],
  ['bin', /waste|disposal|landfill|incinerat|recycl|scrap|sludge|dismantling|demolition/i],
  ['screen', /computer|laptop|screen|monitor|television|desktop|printer|keyboard|server/i],
  ['dish', /network|internet|telecom|router|phone|antenna|data ?cent/i],
  ['chip', /electronic|circuit|semiconductor|transistor|diode|capacitor|resistor|wiring board|component/i],
  ['pylon', /high voltage|transmission|medium voltage|low voltage|voltage|grid|supply mix|import|distribution network|transformer|residual mix/i],
  ['bulb', /electric|lamp|\bled\b|light\b|lighting/i],
  ['barrel', /crude oil|petrol|diesel|heavy fuel|light fuel|\boil\b|naphtha|bitumen|lubric/i],
  ['sphere_tank', /natural gas|\bgas\b|methane|biogas|hydrogen|propane|butane|\bLNG\b|\bNG\b|oxygen|nitrogen/i],
  ['chimney', /coal|lignite|coke|boiler|furnace|heat|combustion|burned|cogen|power plant/i],
  ['pipe', /pipe|pipeline|duct|tube|sewer/i],
  ['drop', /water|irrigation/i],
  ['ingot', /steel|iron|alumin|copper|zinc|nickel|gold|silver|\blead\b|chrom|\bmetal|brass|bronze|platinum|\btin\b|magnesium|titanium/i],
  ['gear', /machin|drilling|milling|turning|welding|engine|motor|pump|compressor|casting|rolling|forging/i],
  ['bricks', /brick|cement|concrete|clay|tile|mortar|gypsum|plaster|ceramic|gravel|sand\b|limestone|stone|excavat/i],
  ['house', /house|building|window|door|roof|floor|wall|insulation|kitchen|facade|cladding/i],
  ['crane', /construction|infrastructure|plant\b.*unit/i],
  ['flask', /acid|chem|solvent|organic|chlor|sodium|ethyl|propyl|benz|pesticide|herbicide|phosph|sulph|sulf|ammoni|oxide|-compounds|resin|paint/i],
  ['tanks', /plastic|poly|at plant|storage/i],
  ['hvac', /ventilation|cooling|refrigerant|air\b/i],
];

const THEME_EMBLEM: Record<Theme, Emblem> = {
  energy: 'pylon', fuel: 'chimney', metal: 'gear', chemistry: 'tanks', electronics: 'chip', construction: 'crane',
  transport: 'truck_big', wood: 'logs', farm: 'silo', food: 'apple', textile: 'shirt', water: 'watertower',
  waste: 'bin', services: 'hvac',
};

/** The giant object on the roof: the name decides, the classification fills in. */
export function emblemOf(name: string, street: string, theme: Theme): Emblem {
  for (const text of [name, street]) {
    const hit = EMBLEM_WORDS.find(([, re]) => re.test(text));
    if (hit) return hit[0];
  }
  return THEME_EMBLEM[theme];
}
