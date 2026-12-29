export type Lang = 'fr' | 'en';

const FR = {
  tagline: 'Une base de données ACV où l’on se promène.',
  pitch: 'Chaque immeuble est un procédé. Plus il est haut, plus il pèse, à côté des procédés mesurés dans la même unité. Poussez une porte, suivez les fournisseurs.',
  database: 'Base de données', category: 'Catégorie d’impact', language: 'Langue', quality: 'Qualité', low: 'Légère', high: 'Belle', sound: 'Son', on: 'Oui', off: 'Non',
  enter: 'Entrer en ville', resume: 'Reprendre la visite', loading: 'Le moteur ouvre la base…', building: 'La ville se construit…',
  scoring: 'Volca calcule : {done} procédés sur {total}', scored: '{total} procédés calculés',
  noEngine: 'Le moteur Volca ne répond pas.', noEngineHint: 'Vérifiez qu’il tourne, puis rechargez la page.', noBase: 'Aucune base n’est chargée dans ce moteur.', retry: 'Réessayer',
  noBaseHint: 'Chargez-en une dans Volca, puis revenez.', asleep: 'Cet espace dort.', asleepHint: 'Ouvrez-le dans Volca pour le réveiller, puis revenez.', openSpace: 'Ouvrir l’espace dans Volca',
  account: 'Il faut un compte pour visiter cette ville.', accountHint: 'Connectez-vous, puis revenez.', signIn: 'Se connecter', tooMany: 'Trop de demandes à la minute sur le moteur public. Patientez un peu.',
  terms: 'Conditions d’utilisation de {name}', termsAgree: 'J’ai lu ces conditions et je m’engage à les respecter', termsGo: 'Accepter et ouvrir la ville',
  usageAnonymous: 'L’éditeur voit combien de fois chacun de ses procédés sert à un calcul, sans le nom des lecteurs.',
  usageOrganizations: 'L’éditeur voit combien de fois chacun de ses procédés sert à un calcul, avec l’organisation et le domaine de courriel de chaque lecteur, jamais son adresse.',
  yours: 'Vos propres bases ACV se visitent aussi.', signUp: 'Créer un compte gratuit',
  processes: 'procédés', districts: 'quartiers',
  aimEnter: 'Entrer', aimWays: 'Voir ses fournisseurs', noScore: 'Pas de score pour cette catégorie', waiting: 'Score en cours de calcul', perUnit: 'pour {amount} {unit}',
  rank: 'Plus lourd que {pct} des procédés mesurés en {unit}', obsolete: 'Procédé obsolète', street: 'rue',
  exit: 'Sortie', suppliers: 'Fournisseurs', consumers: 'Consommateurs', usedBy: 'Utilisé par {n} procédés', usedByOne: 'Utilisé par 1 procédé', usedByNone: 'Aucun procédé de la base ne l’utilise',
  onSite: 'Sur place', ofScore: 'du score', others: 'Autres fournisseurs', nothingOnSite: 'Rien d’émis ni de prélevé sur place ne compte dans cette catégorie.',
  supplier: 'fournisseur', emission: 'émission', resource: 'ressource', waste: 'déchet', coproduct: 'coproduit',
  allScores: 'Toutes les catégories', about: 'Ce procédé', noText: 'La base ne donne pas de description.',
  goThrough: 'Passer la porte', noDoor: 'Fournisseur inconnu de la base',
  search: 'Chercher un procédé', searchHint: 'acier, electricity, milk…', nothingFound: 'Rien ne correspond.', results: '{n} résultats', oneResult: '1 résultat', firstResults: 'Les {n} premiers résultats sur {total}',
  guide: 'Itinéraire', teleport: 'Y aller tout de suite', visitIt: 'Entrer', map: 'Plan de la ville', mapHint: 'Cliquez un immeuble. Molette pour agrandir, glisser pour déplacer.', close: 'Fermer',
  arrived: 'Vous êtes arrivé', routeTo: 'Itinéraire vers {name}', routeOff: 'Itinéraire effacé',
  ledger: 'Inventaire', share: 'Part du score', amount: 'Quantité', name: 'Nom', place: 'Lieu', kind: 'Nature',
  visionOn: 'Vision impact : du bleu (léger) au rouge (lourd)', visionOff: 'Vision normale', night: 'Le temps passe…',
  arcsOn: '{n} fournisseurs et {m} consommateurs reliés', arcsFail: 'Visez d’abord un immeuble',
  carIn: 'Contact', carOut: 'Moteur coupé', carNo: 'Posez-vous d’abord à terre',
  lava: 'Le moteur est chaud !', summit: 'Au sommet : tout ce que vous voyez est calculé sous vos pieds.',
  newDistrict: 'Quartier découvert', visited: 'visités', found: 'quartiers',
  mission: 'Enquête d’impact', missionKey: 'enquête', missionWait: 'Le moteur cherche une affaire…', missionNone: 'Aucune affaire trouvée dans cette catégorie. Essayez-en une autre.',
  brief: '« {name} » : {score} {unit}. Un seul procédé, quelque part en amont, pèse {pct} de ce total par ce qu’il émet ou prélève lui-même. Trouvez-le de porte en porte.',
  licence: 'Licence de la base :', briefGo: 'Suivre l’affaire', missionAt: 'Rendez-vous sur place, puis entrez', doors: 'Portes', best: 'au mieux {n}',
  far: 'Coupable à {n} portes', near: 'Coupable derrière une de ces portes', lost: 'Fausse piste : revenez en arrière (R)',
  solved: 'Affaire résolue', solvedText: '« {name} » pèse {pct} du score de « {root} ». Portes franchies : {doors}. Chemin le plus court : {par}.',
  again: 'Nouvelle enquête', stay: 'Continuer la visite', giveUp: 'Abandonner l’enquête', dropped: 'Enquête abandonnée',
  menu: 'Pause', help: 'Commandes', changeCity: 'Changer de base', error: 'Le moteur a refusé la demande', backToVolca: '← Retour à Volca', openVolca: 'Volca, le moteur d’ACV derrière cette ville', data: 'Données :',
  kMove: 'marcher', kLook: 'regarder', kRun: 'courir', kJump: 'sauter ; maintenir pour voler en jetpack', fly: 'jetpack (maintenir)', kEnter: 'entrer, passer une porte', kBack: 'revenir au procédé précédent', kExit: 'sortir dans la rue',
  kCar: 'voiture', kVision: 'vision impact', kArcs: 'fournisseurs et consommateurs', kMap: 'plan', kSearch: 'chercher', kLedger: 'inventaire (dans un immeuble)', kMission: 'enquête d’impact', kTime: 'faire passer le temps', kHelp: 'cette aide', kMouse: 'souris', kSpace: 'espace', kShift: 'maj',
  sizeNote: 'Hauteur : rang du score parmi les procédés de même unité. On ne compare jamais 1 kg à 1 km.',
  volcano: 'Le moteur', beach: 'La plage',
  tMove: 'Glissez à gauche pour marcher, à droite pour regarder. Maintenez ⬆ pour voler.', tFly: 'Maintenez Espace : le jetpack vous emporte.',
};
type Key = keyof typeof FR;
const EN: Record<Key, string> = {
  tagline: 'An LCA database you can walk through.',
  pitch: 'Every building is a process. The taller it is, the more it weighs beside processes measured in the same unit. Push a door, follow the suppliers.',
  database: 'Database', category: 'Impact category', language: 'Language', quality: 'Quality', low: 'Light', high: 'Beautiful', sound: 'Sound', on: 'On', off: 'Off',
  enter: 'Enter the city', resume: 'Resume the visit', loading: 'The engine opens the database…', building: 'The city is being built…',
  scoring: 'Volca is computing: {done} of {total} processes', scored: '{total} processes computed',
  noEngine: 'The Volca engine does not answer.', noEngineHint: 'Check that it is running, then reload the page.', noBase: 'No database is loaded in this engine.', retry: 'Try again',
  noBaseHint: 'Load one in Volca, then come back.', asleep: 'This workspace is asleep.', asleepHint: 'Open it in Volca to wake it up, then come back.', openSpace: 'Open the workspace in Volca',
  account: 'You need an account to visit this city.', accountHint: 'Sign in, then come back.', signIn: 'Sign in', tooMany: 'Too many requests in a minute on the public engine. Wait a little.',
  terms: 'Terms of use of {name}', termsAgree: 'I have read, understood and agree to abide by these terms', termsGo: 'Accept and open the city',
  usageAnonymous: 'Its publisher sees how often each of its processes is computed with, without the readers’ names.',
  usageOrganizations: 'Its publisher sees how often each of its processes is computed with, and the organization and email domain of each reader, never the address.',
  yours: 'You can visit your own LCA databases too.', signUp: 'Create a free account',
  processes: 'processes', districts: 'districts',
  aimEnter: 'Enter', aimWays: 'See its suppliers', noScore: 'No score in this category', waiting: 'Score being computed', perUnit: 'per {amount} {unit}',
  rank: 'Heavier than {pct} of the processes measured in {unit}', obsolete: 'Obsolete process', street: 'street',
  exit: 'Way out', suppliers: 'Suppliers', consumers: 'Consumers', usedBy: 'Used by {n} processes', usedByOne: 'Used by 1 process', usedByNone: 'No process of the database uses it',
  onSite: 'On site', ofScore: 'of the score', others: 'Other suppliers', nothingOnSite: 'Nothing emitted or extracted on site counts in this category.',
  supplier: 'supplier', emission: 'emission', resource: 'resource', waste: 'waste', coproduct: 'co-product',
  allScores: 'All categories', about: 'This process', noText: 'The database gives no description.',
  goThrough: 'Go through', noDoor: 'Supplier unknown to the database',
  search: 'Search for a process', searchHint: 'steel, electricity, milk…', nothingFound: 'Nothing matches.', results: '{n} results', oneResult: '1 result', firstResults: 'First {n} results of {total}',
  guide: 'Show the way', teleport: 'Go there now', visitIt: 'Enter', map: 'City map', mapHint: 'Click a building. Wheel to zoom, drag to move.', close: 'Close',
  arrived: 'You have arrived', routeTo: 'Route to {name}', routeOff: 'Route cleared',
  ledger: 'Inventory', share: 'Share of the score', amount: 'Amount', name: 'Name', place: 'Place', kind: 'Kind',
  visionOn: 'Impact vision: from blue (light) to red (heavy)', visionOff: 'Normal vision', night: 'Time goes by…',
  arcsOn: '{n} suppliers and {m} consumers linked', arcsFail: 'Look at a building first',
  carIn: 'Engine on', carOut: 'Engine off', carNo: 'Get your feet on the ground first',
  lava: 'The engine is hot!', summit: 'The summit: everything you see is computed under your feet.',
  newDistrict: 'District discovered', visited: 'visited', found: 'districts',
  mission: 'Impact investigation', missionKey: 'investigation', missionWait: 'The engine is looking for a case…', missionNone: 'No case found in this category. Try another one.',
  brief: '“{name}”: {score} {unit}. One single process, somewhere upstream, makes up {pct} of this total through what it emits or extracts itself. Find it, door after door.',
  licence: 'Database licence:', briefGo: 'Take the case', missionAt: 'Get there, then go in', doors: 'Doors', best: 'at best {n}',
  far: 'Culprit {n} doors away', near: 'Culprit behind one of these doors', lost: 'Wrong track: go back (R)',
  solved: 'Case solved', solvedText: '“{name}” makes up {pct} of the score of “{root}”. Doors gone through: {doors}. Shortest way: {par}.',
  again: 'New investigation', stay: 'Go on visiting', giveUp: 'Drop the investigation', dropped: 'Investigation dropped',
  menu: 'Paused', help: 'Controls', changeCity: 'Change database', error: 'The engine refused the request', backToVolca: '← Back to Volca', openVolca: 'Volca, the LCA engine behind this city', data: 'Data:',
  kMove: 'walk', kLook: 'look', kRun: 'run', kJump: 'jump; hold to fly with the jetpack', fly: 'jetpack (hold)', kEnter: 'enter, go through a door', kBack: 'back to the previous process', kExit: 'out to the street',
  kCar: 'car', kVision: 'impact vision', kArcs: 'suppliers and consumers', kMap: 'map', kSearch: 'search', kLedger: 'inventory (inside a building)', kMission: 'impact investigation', kTime: 'let time go by', kHelp: 'this help', kMouse: 'mouse', kSpace: 'space', kShift: 'shift',
  sizeNote: 'Height: rank of the score among processes of the same unit. 1 kg is never compared with 1 km.',
  volcano: 'The engine', beach: 'The beach',
  tMove: 'Slide on the left to walk, on the right to look. Hold ⬆ to fly.', tFly: 'Hold Space: the jetpack takes you up.',
};

let lang: Lang = navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en';
export const current = (): Lang => lang;
export function speak(next: Lang): void { lang = next; document.documentElement.lang = next; }
export type { Key };
export function t(key: Key, values: Record<string, string | number> = {}): string {
  // French sets a space that never breaks before these signs.
  const text = lang === 'fr' ? FR[key].replace(/ (?=[:;!?»])/g, '\u{a0}').replace(/« /g, '«\u{a0}') : EN[key];
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
}

/** Impact categories of EF 3.1 in French; any other keeps the name its method gives it. */
const CATEGORIES: Record<string, string> = {
  'Climate change': 'Changement climatique', 'Acidification': 'Acidification', 'Ecotoxicity, freshwater': 'Écotoxicité, eau douce',
  'EF-particulate Matter': 'Particules fines', 'Eutrophication marine': 'Eutrophisation marine', 'Eutrophication, freshwater': 'Eutrophisation, eau douce',
  'Eutrophication, terrestrial': 'Eutrophisation terrestre', 'Human toxicity, cancer': 'Toxicité humaine, cancer', 'Human toxicity, non-cancer': 'Toxicité humaine, hors cancer',
  'Ionising radiation, human health': 'Rayonnements ionisants', 'Land use': 'Usage des sols', 'Ozone depletion': 'Appauvrissement de l’ozone',
  'Photochemical ozone formation - human health': 'Formation d’ozone photochimique', 'Resource use, fossils': 'Ressources fossiles',
  'Resource use, minerals and metals': 'Ressources minérales et métalliques', 'Water use': 'Usage de l’eau',
};
export const categoryName = (name: string): string => (lang === 'fr' ? CATEGORIES[name] ?? name : name);
